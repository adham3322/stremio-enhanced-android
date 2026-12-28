package io.github.t6fb3m59.stremioenhanced

import android.content.ContentResolver
import android.net.Uri
import android.provider.OpenableColumns
import java.io.ByteArrayOutputStream
import java.io.InputStream

/** A plugin or theme from "Add from a file". */
class PickedMod(val path: String, val text: String) {
    companion object {
        /** Fails with a message for the user. */
        fun read(resolver: ContentResolver, uri: Uri): PickedMod {
            val path = requireNotNull(AppFiles.modPath(nameOf(resolver, uri))) { "Pick a file that ends in .plugin.js or .theme.css." }
            val bytes = requireNotNull(resolver.openInputStream(uri)) { "The file couldn't be opened." }.use { it.readAtMost(AppFiles.MAX_MOD_SIZE + 1) }
            require(bytes.size <= AppFiles.MAX_MOD_SIZE) { "The file is too large for a plugin or theme." }
            return PickedMod(path, bytes.decodeToString())
        }

        private fun nameOf(resolver: ContentResolver, uri: Uri): String =
            resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
                ?.use { if (it.moveToFirst()) it.getString(0) else null }.orEmpty()

        // InputStream.readNBytes needs Android 13
        private fun InputStream.readAtMost(max: Int): ByteArray {
            val out = ByteArrayOutputStream()
            val buf = ByteArray(16 * 1024)
            while (out.size() < max) {
                val n = read(buf)
                if (n < 0) break
                out.write(buf, 0, n)
            }
            return out.toByteArray()
        }
    }
}
