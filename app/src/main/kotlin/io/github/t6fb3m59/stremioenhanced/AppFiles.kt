package io.github.t6fb3m59.stremioenhanced

import java.io.File

/** The files the page works with: plugins, themes and their settings. Names come from the page, so they're checked here. */
class AppFiles(private val root: File) {
    init { FOLDERS.forEach { File(root, it).mkdirs() } }

    fun readAll(): Map<String, String> = (FOLDERS.flatMap { File(root, it).listFiles().orEmpty().toList() } + root.listFiles().orEmpty())
        .filter { it.isFile && !it.name.endsWith(TEMP) }
        .associate { it.relativeTo(root).invariantSeparatorsPath to it.readText() }

    fun write(name: String, text: String) {
        val file = resolve(name)
        // a crash halfway through leaves the old file
        val temp = File(file.path + TEMP)
        temp.writeText(text)
        if (!temp.renameTo(file)) throw java.io.IOException("Couldn't save $name")
    }

    fun delete(name: String) { resolve(name).delete() }

    private fun resolve(name: String): File {
        require(NAME.matches(name) && ".." !in name && !name.endsWith(TEMP)) { "Not a file name: $name" }
        return File(root, name)
    }

    companion object {
        private val FOLDERS = listOf("plugins", "themes")
        private const val TEMP = ".part"
        private val NAME = Regex("""((plugins|themes)/)?[^/\\\u0000-\u001f]{1,200}""")
        const val MAX_MOD_SIZE = 5 * 1024 * 1024

        /** Where a picked file goes, or null if it's neither a plugin nor a theme. Browsers add " (1)" to repeated downloads. */
        fun modPath(fileName: String): String? {
            val name = fileName.replace(Regex(""" ?\(\d+\)(?=(\.plugin)?\.js$|(\.theme)?\.css$)"""), "")
            return when {
                "/" in name || "\\" in name || ".." in name -> null
                name.endsWith(".plugin.js") -> "plugins/$name"
                name.endsWith(".theme.css") -> "themes/$name"
                else -> null
            }
        }
    }
}
