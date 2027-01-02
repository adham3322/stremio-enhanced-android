import java.net.URI
import java.security.MessageDigest
import java.util.Properties

plugins { alias(libs.plugins.android) }

val appVersion = (findProperty("appVersion") as String?) ?: "0.0.0"

// -Pabis=x86_64 builds one kind only, which is much quicker while testing
val abis = ((findProperty("abis") as String?) ?: "arm64-v8a,armeabi-v7a,x86_64").split(",").toTypedArray()

// 1.2.3-beta.4 -> 1020304, and 1.2.3 -> 1020399, so a release replaces its betas
fun versionCodeOf(v: String): Int {
    val m = Regex("""(\d+)\.(\d+)\.(\d+)(?:-[a-z]+\.(\d+))?""").matchEntire(v) ?: error("not a version: $v")
    val (major, minor, patch, pre) = m.destructured
    return major.toInt() * 1_000_000 + minor.toInt() * 10_000 + patch.toInt() * 100 + (pre.toIntOrNull() ?: 99)
}

// the release key stays outside the repository: a properties file named by SIGNING_PROPERTIES
val signing = System.getenv("SIGNING_PROPERTIES")?.let { path -> Properties().apply { file(path).inputStream().use(::load) } }

android {
    namespace = "io.github.t6fb3m59.stremioenhanced"
    compileSdk { version = release(37) { minorApiLevel = 2 } }
    // any recent NDK will do: Gradle just wants the version spelled out next to the path
    System.getenv("ANDROID_NDK_ROOT")?.let { path ->
        ndkPath = path
        ndkVersion = Properties().apply { file("$path/source.properties").inputStream().use(::load) }.getProperty("Pkg.Revision").trim()
    }

    defaultConfig {
        applicationId = "io.github.adham3322.stremioupscaler"   // its own app, beside the one it was made from
        minSdk = 26
        targetSdk = 36   // 37 would need a permission to reach streaming servers on the home network
        versionName = appVersion
        versionCode = versionCodeOf(appVersion)
        externalNativeBuild { cmake { arguments += listOf("-DANDROID_STL=c++_static", "-DNODE_DIR=${layout.buildDirectory.get()}/node") } }
    }
    signingConfigs {
        if (signing != null) create("release") {
            storeFile = file(signing.getProperty("storeFile"))
            storePassword = signing.getProperty("storePassword")
            keyAlias = signing.getProperty("keyAlias")
            keyPassword = signing.getProperty("storePassword")
        }
    }
    buildTypes {
        debug {
            applicationIdSuffix = ".debug"
            buildConfigField("boolean", "PAGE_DEBUGGING", "true")
        }
        release {
            // -PpageDebugging: a release build for tests, installed beside the real app. Never publish it.
            if (providers.gradleProperty("pageDebugging").isPresent) applicationIdSuffix = ".test"
            buildConfigField("boolean", "PAGE_DEBUGGING", "${providers.gradleProperty("pageDebugging").isPresent}")
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.findByName("release")
        }
    }
    splits { abi { isEnable = true; reset(); include(*abis); isUniversalApk = false } }
    externalNativeBuild { cmake { path = file("src/main/cpp/CMakeLists.txt") } }
    sourceSets["main"].jniLibs.directories.add("${layout.buildDirectory.get()}/node/bin")
    // scripts/avfilter.sh makes it. Without it Clear speech isn't there, and everything else is
    sourceSets["main"].jniLibs.directories.add("${layout.buildDirectory.get()}/avfilter")
    sourceSets["main"].assets.directories.add("${layout.buildDirectory.get()}/licenses")
    // use libmpv's copy of the C++ library: an older one crashes the app
    // and our own libavfilter: the project's files come first
    packaging { jniLibs { useLegacyPackaging = true; pickFirsts.add("**/libavfilter.so") } }
    buildFeatures { buildConfig = true }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    lint { abortOnError = true; warningsAsErrors = false }
}

dependencies {
    implementation(libs.webkit)
    implementation(libs.activity)
    implementation(libs.okhttp)
    implementation(libs.libmpv)
    testImplementation(libs.junit)
    testImplementation(libs.json)
}

// Node for Android isn't on Maven: Stremio's own build of it, checked by hash
abstract class FetchNode : DefaultTask() {
    @get:Input abstract val url: Property<String>
    @get:Input abstract val sha256: Property<String>
    @get:OutputFile abstract val zip: RegularFileProperty

    @TaskAction fun fetch() {
        val out = zip.get().asFile
        URI(url.get()).toURL().openStream().use { input -> out.outputStream().use(input::copyTo) }
        val hash = MessageDigest.getInstance("SHA-256").digest(out.readBytes()).joinToString("") { "%02x".format(it) }
        if (hash != sha256.get()) { out.delete(); error("Node for Android has the wrong hash: $hash") }
    }
}
val fetchNode = tasks.register<FetchNode>("fetchNode") {
    url = "https://github.com/Stremio/nodejs-mobile/releases/download/v18.20.4-stremio01/nodejs-mobile-android.zip"
    sha256 = "b62f0d03b08a164a4c837b850b04bb9018ef0b2ce028a63304c41de4f29c886d"
    zip = layout.buildDirectory.file("node.zip")
}
val unpackNode = tasks.register<Sync>("unpackNode") {
    from(zipTree(fetchNode.flatMap { it.zip }))
    into(layout.buildDirectory.dir("node"))
}
val webBundle = tasks.register<Exec>("webBundle") {
    val web = rootProject.file("web")
    inputs.dir(web.resolve("src")); inputs.file(web.resolve("build.mjs")); inputs.file(web.resolve("package-lock.json"))
    inputs.dir(rootProject.file("vendor/stremio-enhanced/src"))
    outputs.file("src/main/assets/enhanced.js")
    workingDir = web
    commandLine("node", "build.mjs")
}
// the APK carries the licenses of everything in it
val licenses = tasks.register<Sync>("licenses") {
    from(rootProject.file("LICENSE"), rootProject.file("NOTICE"))
    from(rootProject.file("licenses")) { into("licenses") }
    into(layout.buildDirectory.dir("licenses/legal"))
}
tasks.named("preBuild") { dependsOn(unpackNode, webBundle, licenses) }
