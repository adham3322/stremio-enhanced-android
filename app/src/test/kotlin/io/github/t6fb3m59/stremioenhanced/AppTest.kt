package io.github.t6fb3m59.stremioenhanced

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

class AppTest {
    @get:Rule val folder = TemporaryFolder()

    @Test fun filesStayInTheirFolder() {
        val files = AppFiles(folder.root)
        files.write("plugins/a.plugin.js", "one")
        files.write("plugins/a.plugin.js", "two")
        files.write("player-settings.json", "{}")
        assertEquals(mapOf("plugins/a.plugin.js" to "two", "player-settings.json" to "{}"), files.readAll())
        for (bad in listOf("../x", "plugins/../../x", "/etc/x", "other/x", "plugins/a/b", "", "plugins/a\u0000", "plugins\\x"))
            assertThrows(bad, IllegalArgumentException::class.java) { files.write(bad, "x") }
        assertFalse(File(folder.root.parentFile, "x").exists())
        files.delete("plugins/a.plugin.js")
        assertEquals(setOf("player-settings.json"), files.readAll().keys)
    }

    @Test fun pickedFiles() {
        assertEquals("plugins/StremioSync.plugin.js", AppFiles.modPath("StremioSync.plugin.js"))
        assertEquals("plugins/StremioSync.plugin.js", AppFiles.modPath("StremioSync.plugin (1).js"))
        assertEquals("plugins/StremioSync.plugin.js", AppFiles.modPath("StremioSync(2).plugin.js"))
        assertEquals("themes/amoled.theme.css", AppFiles.modPath("amoled.theme.css"))
        for (bad in listOf("a.js", "a.css", "../a.plugin.js", "x/a.plugin.js", "a.plugin.js.txt")) assertNull(bad, AppFiles.modPath(bad))
    }

    @Test fun logsHoldNoAddressesOrKeys() {
        val text = "opening https://debrid.example/KEY123/file.mkv from 192.168.1.20 and 2001:db8::1 GET /opensubHash?videoUrl=https%3A%2F%2Fdebrid.example%2FKEY456%2Fa.mkv or https%253A%252F%252Fd%252FKEY789 at 12:30:45 authKey: \"abc\" token=xyz"
        val clean = AppLog.clean(text)
        for (secret in listOf("KEY123", "KEY456", "KEY789", "192.168", "2001:db8", "abc", "xyz")) assertFalse(secret, secret in clean)
        assertEquals(true, "12:30:45" in clean)
        val server = AppLog.clean("-> GET /08ada5a7a6183aae1e09d831df6748d566095a10/3?tr=tracker%3Ahttps%3A%2F%2Ft.example%2FKEY1%2Fannounce&tr=tracker%3Audp%3A%2F%2FKEY2.example%3A80")
        for (secret in listOf("08ada5a7", "KEY1", "KEY2")) assertFalse(secret, secret in server)
    }

    @Test fun logMessagesTakeOneLine() {
        assertEquals("a | b | c", AppLog.oneLine(" a\n  b \n\n c\n", 600))
        assertEquals(203, AppLog.oneLine("x".repeat(5000), 200).length)
    }

    @Test fun repeatedLogLinesAreCounted() {
        val repeats = Repeats()
        val written = (1..250).mapNotNull { repeats.next("same", it.toLong()) }
        assertEquals(listOf("same", "same (10 times)", "same (100 times)"), written)
        assertEquals("other", repeats.next("other", 251))
        assertNull(repeats.next("same", 252))
        assertEquals("same", repeats.next("same", 20_000))
    }

    @Test fun mpvOnlyDoesWhatStremioNeeds() {
        val url = "https://a.example/f.mkv"
        for (good in listOf(listOf("loadfile", url), listOf("loadfile", url, "replace"), listOf("loadfile", url, "replace", "-1", "start=+60.5"), listOf("stop"),
            listOf("seek", "10", "absolute+exact"), listOf("sub-add", "http://127.0.0.1:11480/s.vtt", "auto", "x", "eng"), listOf("sub-remove", "2")))
            assertEquals("$good", true, MpvRules.command(good))
        for (bad in listOf(listOf("run", "sh"), listOf("subprocess"), listOf("screenshot-to-file", "/data/x"), listOf("load-script", "x.lua"), listOf("set", "pause", "no"),
            listOf("loadfile", "file:///data/x"), listOf("loadfile", "/data/x"), listOf("loadfile", "edl://x"), listOf("loadfile", url, "append"),
            listOf("loadfile", url, "replace", "-1", "start=+1,stream-record=/data/x"), listOf("loadfile", "$url\n"), listOf("sub-add", "file:///data/x"),
            listOf("change-list", "glsl-shaders", "append", "/data/x"), listOf("seek", "x"), emptyList()))
            assertFalse("$bad", MpvRules.command(bad))
        for (bad in listOf("stream-record", "log-file", "glsl-shaders", "script-opts", "sub-files", "options/log-file", "include")) assertFalse(bad, MpvRules.set(bad, "/data/x"))
        assertFalse(MpvRules.set("input-default-bindings", "yes"))
        assertEquals(true, MpvRules.set("hwdec", "mediacodec,mediacodec-copy"))
    }

    @Test fun theServerKeepsItsPortUnlessAnotherProfileHasIt() {
        val ports = 11480..11575 step 5
        assertEquals(11480, ServerControl.choosePort(11480, ports) { true })
        assertEquals(11485, ServerControl.choosePort(11480, ports) { it != 11480 })
        assertEquals(11490, ServerControl.choosePort(11490, ports) { true })
        assertEquals(11480, ServerControl.choosePort(11490, ports) { it != 11490 })
        assertEquals(11480, ServerControl.choosePort(11480, ports) { false })
    }

    @Test fun samsungGetsTheOlderSound() {
        assertEquals(true, MpvPlayer.olderSound("samsung", 36))
        assertFalse(MpvPlayer.olderSound("Google", 36))
        assertEquals(true, MpvPlayer.olderSound("Google", 31))
    }

    @Test fun paddingIsCutOff() {
        assertNull(Trim.of(Size(1920, 1080), Size(1920, 1080)))
        assertNull(Trim.of(Size(0, 0), Size(1920, 1088)))
        val rows = Trim.of(Size(1920, 1080), Size(1920, 1088))!!
        assertEquals("1920x1071+0+0", rows.crop)
        assertEquals(1080 / 1088.0, rows.stretch, 1e-9)
        assertEquals("1897x1071+0+0", Trim.of(Size(1920, 1080), Size(1942, 1088))!!.crop)
        assertEquals(16 / 9.0, Trim.aspect("16:9")!!, 1e-9)
        assertEquals(1.85, Trim.aspect("1.85")!!, 1e-9)
        assertNull(Trim.aspect("no"))
    }

    /** Stremio Enhanced's own list, so an update there can't leave this one behind. */
    @Test fun mpvRulesMatchStremioEnhanced() {
        val source = File("../vendor/stremio-enhanced/src/utils/mpvSecurity.ts").readText()
        fun names(start: String, end: String) = Regex("""'([a-z][a-z0-9/-]*)'""").findAll(source.substringAfter(start).substringBefore(end)).map { it.groupValues[1] }.toSet()
        val set = names("const BOOL_SET_PROPERTIES", "const ALLOWED_SUB_ASS_OVERRIDE_VALUES") + names("const SPECIAL_SET_PROPERTIES", "]);") - "glsl-shaders"
        assertEquals(set, MpvRules.SET)
        assertEquals(set + names("const ALLOWED_READ_ONLY_PROPERTIES", "]);"), MpvRules.READ)
    }

    @Test fun serverVersions() {
        assertEquals("4.25.2", ServerScript.versionOf("https://dl.strem.io/server/v4.25.2/desktop/server.js\n"))
        for (bad in listOf("", "4.25.2", "http://dl.strem.io/server/v4.25.2/desktop/server.js", "https://dl.strem.io/server/v4.25.2/../x/desktop/server.js",
            "https://evil.example/server/v4.25.2/desktop/server.js")) assertNull(bad, ServerScript.versionOf(bad))
        assertEquals(true, ServerScript.older("4.9.0", "4.10.0"))
        assertFalse(ServerScript.older("4.10.0", "4.10.0"))
        assertFalse(ServerScript.older("5.0.0", "4.99.9"))
    }

    @Test fun brokenServerUpdateGoesBack() {
        fun put(where: String, version: String) = File(folder.root, where).run {
            mkdirs(); File(this, "server.js").writeText(version); File(this, "version").writeText(version)
        }
        val script = ServerScript(folder.root)
        assertFalse(script.ready)
        put(".", ServerScript.VERSION); script.markWorking()
        put("next", "99.0.0"); script.useNext()
        assertEquals("99.0.0", script.installed)
        assertNull(script.waiting)
        assertFalse(script.proven)
        assertEquals(true, script.reject())
        assertEquals(ServerScript.VERSION, script.installed)
        assertEquals(ServerScript.VERSION, File(folder.root, "server.js").readText())
        assertEquals(true, script.proven)
        assertFalse(script.reject())   // the app's own version stays
        put(".", "1.0.0")
        assertFalse(script.ready)
    }

    @Test fun externalPlayers() {
        val vlc = PlayerLink.parse("intent://films.example/a%20b.mkv?key=1#Intent;package=org.videolan.vlc;type=video;scheme=https;end")
        assertEquals(PlayerLink.Film("https://films.example/a%20b.mkv?key=1", "org.videolan.vlc"), vlc)
        val any = PlayerLink.parse("intent://127.0.0.1:11480/abc/0#Intent;type=video/any;scheme=https;end")
        assertEquals(PlayerLink.Film("http://127.0.0.1:11480/abc/0", null), any)
        for (bad in listOf("intent://x/a#Intent;type=text/html;scheme=https;end", "intent://x/a#Intent;type=video;scheme=file;end",
            "intent://x/a#Intent;type=video;scheme=https;package=a/b;end", "intent:#Intent;component=a.b/.C;end", "https://x/a")) assertNull(bad, PlayerLink.parse(bad))
    }

    @Test fun pageReleases() {
        val hash = "a".repeat(64)
        fun release(tag: String, digest: String = "sha256:$hash", from: String = "https://github.com/Stremio/stremio-web/releases/download/$tag") =
            """{"tag_name":"$tag","prerelease":false,"draft":false,"published_at":"2026-12-17T15:00:00Z",
               "assets":[{"name":"stremio-web.zip","digest":"$digest","browser_download_url":"$from/stremio-web.zip"}]}"""
        val list = listOf(release("v6.3.2"), release("v6.1.3"), release("v5.2.0"), release("v6.4.0-beta.1"), release("v6.3.1", digest = ""),
            release("v6.3.0", from = "https://evil.example")).joinToString(",", "[", "]")
        assertEquals(listOf("6.3.2", "6.1.3"), PageVersions.parse(list).map { it.version })
        assertEquals(hash, PageVersions.parse(list)[0].file.sha256)
    }

    @Test fun updatesHaveAVersion() {
        for (good in listOf("0.3.7-upscaler.5", "1.2.3", "0.3.7-beta.12")) assertTrue(good, AppUpdate.VERSION.matches(good))
        for (bad in listOf("", "latest", "1.2", "1.2.3/../x", "1.2.3-upscaler", "v1.2.3", "1.2.3?x")) assertFalse(bad, AppUpdate.VERSION.matches(bad))
    }

    @Test fun pageFilesStayInTheirFolder() {
        fun zip(vararg names: String) = ByteArrayOutputStream().also { out ->
            ZipOutputStream(out).use { z -> names.forEach { z.putNextEntry(ZipEntry(it)); z.write(1); z.closeEntry() } }
        }.toByteArray().inputStream()
        val to = File(folder.root, "page")
        PageVersions.unpack(zip("build/index.html", "build/abc/scripts/main.js", "build/abc/scripts/main.js.map"), to)
        assertEquals(setOf("index.html", "main.js"), to.walk().filter { it.isFile }.map { it.name }.toSet())
        assertThrows(IOException::class.java) { PageVersions.unpack(zip("build/../../outside.js"), to) }
        assertFalse(File(folder.root.parentFile, "outside.js").exists())
    }

    @Test fun upscalerFitsTheFilmAndTheScreen() {
        val tv = Size(1920, 1080); val phone = Size(1440, 3120)   // held upright
        fun pick(w: Upscaler, width: Int, height: Int, on: Size) = Upscaler.pick(w, Size(width, height), on)
        assertEquals(Upscaler.LARGE, pick(Upscaler.LARGE, 720, 480, tv))
        assertEquals(Upscaler.LARGE, pick(Upscaler.LARGE, 1280, 720, tv))
        assertEquals(Upscaler.SMALL, pick(Upscaler.SMALL, 1280, 720, tv))
        assertEquals("as large as the screen", Upscaler.OFF, pick(Upscaler.LARGE, 1920, 1080, tv))
        assertEquals("a wide film of that size", Upscaler.OFF, pick(Upscaler.LARGE, 1920, 800, tv))
        assertEquals("larger", Upscaler.OFF, pick(Upscaler.SMALL, 3840, 2160, tv))
        assertEquals("too large for the large one", Upscaler.SMALL, pick(Upscaler.LARGE, 1920, 1080, phone))
        assertEquals("the phone is turned for the film", Upscaler.LARGE, pick(Upscaler.LARGE, 854, 480, phone))
        assertEquals("the shader would do nothing", Upscaler.OFF, pick(Upscaler.LARGE, 1600, 900, tv))
        for (unknown in listOf(Size(0, 0), Size(0, 480))) assertEquals(Upscaler.OFF, Upscaler.pick(Upscaler.LARGE, unknown, tv))
        assertEquals(Upscaler.OFF, pick(Upscaler.LARGE, 720, 480, Size(0, 0)))
        assertEquals(Upscaler.OFF, pick(Upscaler.OFF, 720, 480, tv))
    }

    @Test fun upscalersAreKnownByName() {
        for (u in Upscaler.entries) assertEquals(u, Upscaler.of(u.id))
        for (bad in listOf("", "LARGE", "best", "../x", "/etc/x")) assertThrows(bad, IllegalArgumentException::class.java) { Upscaler.of(bad) }
        assertEquals(listOf(Upscaler.OFF, Upscaler.OFF, Upscaler.SMALL), Upscaler.entries.map { it.lighter })
        for (file in Upscaler.entries.mapNotNull { it.file }) assertEquals(file, true, File("src/main/assets/shaders/$file").isFile)
    }

    @Test fun slowDrawingIsNoticedOnlyWhenItLasts() {
        fun seconds(vararg dropped: Int): Int? { val s = SlowDrawing(); var sum = 0; s.next(0); dropped.forEachIndexed { i, d -> sum += d; if (s.next(sum)) return i }; return null }
        assertEquals(4, seconds(9, 9, 9, 9, 9, 9))
        assertNull("a hiccup", seconds(30, 20, 0, 0, 0, 0, 0, 0))
        assertNull("now and then", seconds(9, 0, 9, 0, 9, 0, 9, 0, 9, 0, 9, 0))
        assertNull("one or two are normal", seconds(2, 2, 2, 2, 2, 2, 2, 2, 2))
        val s = SlowDrawing()
        for (d in listOf(0, 9, 18, 27, 36)) assertFalse(s.next(d))
        assertFalse("the count starts again with a new film", s.next(0))
    }

    @Test fun upscalerDrawsAsLargeAsAsked() {
        assertEquals("the screen's own", null, Upscaler.surface(Size(1920, 1080), 0))
        assertEquals("already that", null, Upscaler.surface(Size(1920, 1080), 1080))
        assertEquals(Size(3840, 2160), Upscaler.surface(Size(1920, 1080), 2160))
        assertEquals("a long phone", Size(4680, 2160), Upscaler.surface(Size(2340, 1080), 2160))
        assertEquals("held upright", Size(2160, 4680), Upscaler.surface(Size(1080, 2340), 2160))
        assertEquals("less than the screen", Size(2340, 1080), Upscaler.surface(Size(3120, 1440), 1080))
        for (bad in listOf(-1, 5, 99999)) assertNull(Upscaler.surface(Size(1920, 1080), bad))
        assertNull(Upscaler.surface(Size(0, 0), 2160))
    }

    @Test fun upscalerDoesExactlyWhatIsChosen() {
        val fourK = Size(3840, 2160); val full = Size(1920, 1080)
        assertEquals(Upscaler.SMALL, Upscaler.pick(Upscaler.LARGE, full, fourK))
        assertEquals(Upscaler.LARGE, Upscaler.pick(Upscaler.LARGE, full, fourK, exact = true))
        assertEquals("nothing to make larger", Upscaler.OFF, Upscaler.pick(Upscaler.LARGE, fourK, fourK, exact = true))
        assertEquals("no more than the screen shows", 1080, Upscaler.lines(2160, 1080, exact = false))
        assertEquals(2160, Upscaler.lines(2160, 1080, exact = true))
        assertEquals("a screen nobody knows", 2160, Upscaler.lines(2160, 0, exact = false))
        for (same in listOf(0, 1080, 2160)) assertEquals(same, Upscaler.lines(same, 2160, exact = false))
    }

    @Test fun sharpnessFitsTheFilm() {
        val tv = Size(1920, 1080)
        fun of(width: Int, height: Int, exact: Boolean = false) = Upscaler.sharpness(60, Size(width, height), tv, exact)
        assertEquals("small", 60, of(1280, 720))
        assertEquals("as large as the screen", 60, of(1920, 1080))
        assertEquals("a wide film of that size", 60, of(1920, 800))
        assertEquals("made smaller anyway", 0, of(3840, 2160))
        assertEquals("the limits are off", 60, of(3840, 2160, exact = true))
        assertEquals("unknown", 0, of(0, 0))
        assertEquals("the phone is held upright", 60, Upscaler.sharpness(60, Size(1920, 1080), Size(1440, 3120)))
        assertEquals(0, Upscaler.sharpness(0, Size(1280, 720), tv))
        val text = File("src/main/assets/shaders/${Upscaler.SHARPEN}").readText()
        fun made(percent: Int, half: Boolean, alone: Boolean) = Upscaler.sharpen(text, percent, half, alone).lines().filter { it.startsWith("#define") }
        assertEquals(listOf("#define STRENGTH 0.30", "#define COMPARE 0"), made(30, half = false, alone = true))
        assertEquals(listOf("#define STRENGTH 1.00", "#define COMPARE 1"), made(100, half = true, alone = false))
        assertEquals(listOf("#define STRENGTH 0.05", "#define COMPARE 2"), made(5, half = true, alone = true))
    }

    @Test fun halfTheFilmCanStayAsItWas() {
        for (file in Upscaler.entries.mapNotNull { it.file }) {
            val text = File("src/main/assets/shaders/$file").readText()
            val out = Upscaler.split(text)
            assertEquals(file, 1, Regex("(?m)^//!BIND SUBCONV1\\n//!BIND LUMA$").findAll(out).count())
            assertTrue(file, out.contains("return vec4(res[index.x * 2 + index.y], 0, 0, 1);"))
            assertEquals(file, 1, Regex("(?m)^//!HOOK CHROMA$").findAll(out).count())
            assertEquals(file, 1, Regex("vec2 base = moved \\+ ").findAll(out).count())
            // the limit the app goes by is the shader's own
            assertTrue(file, text.lines().filter { it.startsWith("//!WHEN") }.all { it == "//!WHEN OUTPUT.w LUMA.w / 1.300 > OUTPUT.h LUMA.h / 1.300 > *" })
        }
        assertThrows(IllegalStateException::class.java) { Upscaler.split("//!HOOK LUMA") }
    }

    /** Lines as in a film: every one of another length, with pauses between them. */
    private fun someLines(seconds: Int): Lines {
        val dice = java.util.Random(4); val starts = mutableListOf<Double>(); val ends = mutableListOf<Double>()
        var t = 5.0
        while (t < seconds) { starts += t; ends += t + 0.8 + 3 * dice.nextDouble(); t = ends.last() + 0.2 + 5 * dice.nextDouble() * dice.nextDouble() }
        return Lines(starts.toDoubleArray(), ends.toDoubleArray())
    }
    /** What the detector would say from second [from] on if the lines were said at those times: mostly sure, and sometimes wrong. */
    private fun voices(lines: Lines, real: Timing, from: Double, seconds: Int): FloatArray {
        val dice = java.util.Random(9)
        return FloatArray(seconds * SubtitleMatch.GRID) { i ->
            val t = from + i / SubtitleMatch.GRID.toDouble()
            val talks = (0 until lines.size).any { t >= real.of(lines.starts[it]) && t < real.of(lines.ends[it]) }
            (if (talks) 0.6f + 0.4f * dice.nextFloat() else 0.35f * dice.nextFloat()).let { if (i / 30 % 11 == 3) 0.5f else it }
        }
    }

    @Test fun subtitlesAreFoundInTheFilm() {
        val lines = someLines(3000)
        for (real in listOf(Timing(1.0, 0.0), Timing(1.0, -41.3), Timing(1.0, 73.6), Timing(25 / 23.976, 2.0), Timing(23.976 / 25, -8.0))) for (from in listOf(120.0, 1500.0)) {
            // at another speed, far into the film, the lines have moved a lot: what counts is where they are here
            val found = SubtitleMatch.find(voices(lines, real, from, 120), from, lines)!!
            assertEquals("$real at $from", real.speed, found.speed, 0.001)
            assertEquals("$real at $from", real.of((from - real.shift) / real.speed), found.of((from - real.shift) / real.speed), 0.25)
            assertTrue("$real: $found", found.lead > 0.22f)
        }
    }

    @Test fun anAnswerHasToBeSure() {
        val lines = someLines(3000); val real = Timing(1.0, 12.5)
        fun ask(judge: SubtitleJudge, voice: FloatArray, from: Double) = listOf(60, 90, 120, 150, 180).firstNotNullOfOrNull { judge.next(voice.copyOf(it * SubtitleMatch.GRID), from) }
        assertEquals(12.5, ask(SubtitleJudge(lines), voices(lines, real, 600.0, 180), 600.0)!!.shift, 0.2)
        // another film's subtitles, music, and silence
        val other = java.util.Random(77)
        var level = 0f
        val music = FloatArray(180 * SubtitleMatch.GRID) { if (it % 40 == 0) level = other.nextFloat(); level }
        assertNull(ask(SubtitleJudge(lines), music, 600.0))
        assertNull(ask(SubtitleJudge(lines), FloatArray(180 * SubtitleMatch.GRID), 600.0))
        // two lines fit many places, however well
        val late = (0 until lines.size).filter { it in 8..9 || lines.starts[it] > 62 }
        val two = Lines(late.map { lines.starts[it] }.toDoubleArray(), late.map { lines.ends[it] }.toDoubleArray())
        assertEquals(2, two.between(0.0, 60.0))
        assertNull(SubtitleJudge(two).next(voices(two, Timing(1.0, 0.0), 0.0, 60), 0.0))
        assertEquals(0.0, ask(SubtitleJudge(two), voices(two, Timing(1.0, 0.0), 0.0, 180), 0.0)!!.shift, 0.3)
        // later on it's looked for close to where it was
        assertEquals(12.5, ask(SubtitleJudge(lines, Timing(1.0, 9.0)), voices(lines, real, 1200.0, 180), 1200.0)!!.shift, 0.2)
        assertNull("nobody talks about a few lines", SubtitleMatch.find(FloatArray(60 * SubtitleMatch.GRID), 0.0, Lines(doubleArrayOf(1.0), doubleArrayOf(2.0))))
    }

    @Test fun theDetectorReadsItsWeights() {
        val detector = SpeechDetector(File("src/main/assets/speech/silero-vad.safetensors").readBytes())
        // what the original says about the same sounds (silero_vad.onnx, run by onnxruntime)
        val silence = FloatArray(20) { detector.next(ShortArray(SpeechDetector.CHUNK)) }
        assertTrue("silence: ${silence.last()}", silence.all { it < 0.1f })
        detector.reset()
        val tone = FloatArray(20) { n -> detector.next(ShortArray(SpeechDetector.CHUNK) { i -> (8000 * kotlin.math.sin(2 * Math.PI * 440 * (n * SpeechDetector.CHUNK + i) / SpeechDetector.RATE)).toInt().toShort() }) }
        assertTrue("a tone: ${tone.toList()}", tone.drop(3).all { it < 0.3f })
        // one answer every 32 ms becomes one every 40
        val grid = SubtitleMatch.grid(FloatArray(125) { it.toFloat() }, 125)
        assertEquals(100, grid.size)
        assertEquals(1.25f * 40 - 0.5f, grid[40], 0.01f)
    }

    @Test fun clearSpeechFitsTheSound() {
        assertEquals("", ClearSpeech.OFF.filter(2, "/x"))
        for (level in ClearSpeech.entries.drop(1)) for ((channels, out) in mapOf(1 to "amix=", 2 to "pan=stereo|", 6 to "pan=5.1|", 8 to "pan=5.1|", 4 to "pan=stereo|")) {
            val made = level.filter(channels, "/data/user/0/app/files/rnnoise.rnnn")
            assertTrue(made, out in made && made.startsWith("lavfi=[") && made.endsWith("/TB]") && "arnndn=m=/data/user/0/app/files/rnnoise.rnnn" in made)
            assertEquals(made, channels in listOf(2, 4), "dialoguenhance" in made)
            assertEquals(made, level == ClearSpeech.HIGH, "acompressor" in made)
        }
        // the filters it asks for are the ones that are built
        val built = Regex("FILTERS=(.*)").find(File("../scripts/avfilter.sh").readText())!!.groupValues[1].split(",").toSet()
        val used = ClearSpeech.entries.flatMap { l -> listOf(1, 2, 6).flatMap { Regex("""(?:^lavfi=\[|[,;\]])([a-z]+)=""").findAll(l.filter(it, "x")).map { m -> m.groupValues[1] } } }.toSet() + "asplit"
        assertTrue("$used", used.size > 8 && built.containsAll(used))
        assertThrows(IllegalArgumentException::class.java) { ClearSpeech.of(4) }
    }
}
