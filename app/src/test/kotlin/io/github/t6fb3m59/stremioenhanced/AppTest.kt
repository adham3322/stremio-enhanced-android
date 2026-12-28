package io.github.t6fb3m59.stremioenhanced

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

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
    }
}
