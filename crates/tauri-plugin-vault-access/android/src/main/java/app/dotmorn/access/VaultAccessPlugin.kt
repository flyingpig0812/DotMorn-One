package app.dotmorn.access

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract as Docs
import android.provider.DocumentsContract.Document as Doc
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.webkit.MimeTypeMap
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.LayerDrawable
import android.view.View
import android.webkit.WebView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.activity.result.ActivityResult
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.security.KeyStore
import java.util.concurrent.Executors
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

@InvokeArg
class Exchange {
    lateinit var stage: String
    lateinit var types: String
    lateinit var name: String
    var count: Int = 0
    var depth: Int = 0
    var single: Long = 0
    var max: Long = 0
}

@InvokeArg
class Palette {
    lateinit var theme: String
}

@InvokeArg
class Envelope {
    lateinit var purpose: String
    lateinit var data: String
    var decrypt: Boolean = false
}

private class Budget(private val args: Exchange) {
    private var bytes = 0L
    private var items = 0
    var skipped = 0
    private val buffer = ByteArray(64 * 1024)

    fun visit(depth: Int) {
        check(++items <= args.count && depth <= args.depth)
    }

    fun copy(source: InputStream, output: OutputStream) {
        var size = 0L
        while (true) {
            val n = source.read(buffer)
            if (n < 0) break
            size += n
            bytes += n
            check(size <= args.single && bytes <= args.max)
            output.write(buffer, 0, n)
        }
        output.flush()
    }
}

@TauriPlugin
class VaultAccessPlugin(private val activity: Activity) : Plugin(activity) {
    private val resolver = activity.contentResolver
    private val preferences = activity.getSharedPreferences("folder-access", Activity.MODE_PRIVATE)
    private val queue = Executors.newSingleThreadExecutor()
    private val flags = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
    private var picking = false
    private val navigationColor = Color.parseColor("#19191d")
    private val backdrop = ColorDrawable(navigationColor)
    private val bars = LayerDrawable(arrayOf(ColorDrawable(navigationColor), backdrop))

    // Android 15+ draws behind system bars by default. Give the WebView a
    // single safe content rectangle including the software keyboard.
    override fun load(webView: WebView) {
        activity.runOnUiThread {
            val root = activity.findViewById<View>(android.R.id.content)
            root.background = bars
            ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
                val safe = insets.getInsets(WindowInsetsCompat.Type.systemBars()
                    or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
                // Some three-button navigation overlays keep white glyphs
                // despite requesting a light bar. Reserve a dark strip exactly
                // as wide as the OS controls (also when the device rotates).
                val nav = insets.getInsets(WindowInsetsCompat.Type.navigationBars())
                bars.setLayerInset(1, nav.left, 0, nav.right, nav.bottom)
                bars.setBounds(0, 0, view.width, view.height)
                view.setPadding(safe.left, safe.top, safe.right, safe.bottom)
                WindowInsetsCompat.CONSUMED
            }
            ViewCompat.requestApplyInsets(root)
        }
    }

    @Command
    fun style(invoke: Invoke) {
        val theme = invoke.parseArgs(Palette::class.java).theme
        activity.runOnUiThread {
            val window = activity.window
            val background = when (theme) {
                "dark" -> "#151517"
                "lavender" -> "#f8f9fb"
                else -> "#f4f4f4"
            }
            backdrop.color = Color.parseColor(background)
            // The translucent three-button scrim otherwise overrides our
            // background on edge-to-edge screens independently of the theme.
            if (android.os.Build.VERSION.SDK_INT >= 29) window.isNavigationBarContrastEnforced = false
            if (android.os.Build.VERSION.SDK_INT < 35) {
                @Suppress("DEPRECATION")
                window.navigationBarColor = navigationColor
            }
            val controls = WindowCompat.getInsetsController(window, window.decorView)
            controls.isAppearanceLightStatusBars = theme != "dark"
            controls.isAppearanceLightNavigationBars = false
            invoke.resolve(JSObject())
        }
    }


    private fun perform(invoke: Invoke, message: String, work: () -> JSObject) {
        queue.execute {
            try { invoke.resolve(work()) }
            catch (_: Exception) { invoke.reject(message) }
        }
    }

    private fun selected(): Uri? = preferences.getString("tree", null)?.let { Uri.parse(it) }
    private fun root(tree: Uri) = Docs.buildDocumentUriUsingTree(tree, Docs.getTreeDocumentId(tree))
    private fun name(uri: Uri): String = requireNotNull(
        resolver.query(uri, arrayOf(Doc.COLUMN_DISPLAY_NAME), null, null, null)
            ?.use { if (it.moveToFirst()) it.getString(0) else null }
    )
    private fun allowed(tree: Uri) = resolver.persistedUriPermissions.any {
        it.uri == tree && it.isReadPermission && it.isWritePermission
    }
    private fun status(tree: Uri?): JSObject {
        val title = runCatching { if (tree != null && allowed(tree)) name(root(tree)) else null }.getOrNull()
        return JSObject().apply { put("granted", title != null); put("name", title ?: "") }
    }

    @Command
    fun inspect(invoke: Invoke) = perform(invoke, "无法读取目录授权") { status(selected()) }

    @Command
    fun grant(invoke: Invoke) {
        activity.runOnUiThread {
            if (picking) {
                invoke.reject("请先完成正在进行的目录授权")
                return@runOnUiThread
            }
            picking = true
            try {
                val request = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
                request.addFlags(flags or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION or Intent.FLAG_GRANT_PREFIX_URI_PERMISSION)
                startActivityForResult(invoke, request, "picked")
            } catch (_: Exception) {
                picking = false
                invoke.reject("系统目录选择器不可用")
            }
        }
    }

    @ActivityCallback
    fun picked(invoke: Invoke, result: ActivityResult) {
        picking = false
        val selected = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || selected == null) {
            invoke.reject("已取消目录授权")
            return
        }
        perform(invoke, "目录授权失败，请选择允许读写的目录") {
            val previous = this.selected()
            check(selected.scheme == "content" && Docs.isTreeUri(selected))
            check(((result.data?.flags ?: 0) and flags) == flags)
            resolver.takePersistableUriPermission(selected, flags)
            try {
                check(allowed(selected))
                val title = name(root(selected))
                check(preferences.edit().putString("tree", selected.toString()).commit())
                if (previous != null && previous != selected) {
                    runCatching { resolver.releasePersistableUriPermission(previous, flags) }
                }
                JSObject().apply { put("granted", true); put("name", title) }
            } catch (e: Exception) {
                if (selected != previous) runCatching { resolver.releasePersistableUriPermission(selected, flags) }
                throw e
            }
        }
    }

    @Command
    fun forget(invoke: Invoke) = perform(invoke, "目录授权撤销失败") {
        val previous = selected()
        if (previous != null && allowed(previous)) resolver.releasePersistableUriPermission(previous, flags)
        check(preferences.edit().remove("tree").commit())
        status(null)
    }

    private fun local(args: Exchange): File {
        val folder = File(args.stage).canonicalFile
        // Rust creates a fresh private staging folder. Never accept a renderer-supplied path.
        check(folder.isDirectory && folder.name.startsWith(".exchange-"))
        check(folder.parentFile == File(activity.dataDir, "Libraries").canonicalFile)
        return folder
    }

    private fun importFrom(tree: Uri, args: Exchange, meter: Budget, id: String, to: File, depth: Int) {
        val uri = Docs.buildChildDocumentsUriUsingTree(tree, id)
        val fields = arrayOf(Doc.COLUMN_DOCUMENT_ID, Doc.COLUMN_DISPLAY_NAME, Doc.COLUMN_MIME_TYPE)
        val types = args.types.split(" ")
        requireNotNull(resolver.query(uri, fields, null, null, null)).use { rows ->
            check(!rows.extras.getBoolean(Docs.EXTRA_LOADING) && !rows.extras.containsKey(Docs.EXTRA_ERROR))
            while (rows.moveToNext()) {
                meter.visit(depth)
                val childId = requireNotNull(rows.getString(0))
                val title = requireNotNull(rows.getString(1))
                val directory = rows.getString(2) == Doc.MIME_TYPE_DIR
                check(title.isNotBlank() && '/' !in title && '\\' !in title && '\u0000' !in title)
                if (title.startsWith(".") || (!directory && title.substringAfterLast('.', "").lowercase() !in types)) {
                    meter.skipped++
                    continue
                }
                val file = File(to, title)
                check(file.canonicalFile.parentFile == to)
                if (directory) {
                    check(file.mkdir())
                    importFrom(tree, args, meter, childId, file, depth + 1)
                } else {
                    check(file.createNewFile())
                    val source = Docs.buildDocumentUriUsingTree(tree, childId)
                    requireNotNull(resolver.openInputStream(source)).use { input ->
                        file.outputStream().use { meter.copy(input, it) }
                    }
                }
            }
        }
    }

    @Command
    fun collect(invoke: Invoke) = perform(invoke, "导入失败，请检查文件名、授权、大小或云端下载状态") {
        val args = invoke.parseArgs(Exchange::class.java)
        val tree = requireNotNull(selected())
        check(allowed(tree))
        val meter = Budget(args)
        importFrom(tree, args, meter, Docs.getTreeDocumentId(tree), local(args), 0)
        JSObject().apply { put("skipped", meter.skipped) }
    }

    private fun add(parent: Uri, type: String, title: String): Uri {
        val uri = requireNotNull(Docs.createDocument(resolver, parent, type, title))
        check(name(uri) == title)
        return uri
    }

    private fun exportTo(from: File, to: Uri, meter: Budget, depth: Int) {
        for (file in requireNotNull(from.listFiles())) {
            meter.visit(depth)
            check(file.canonicalFile == file && !file.name.startsWith("."))
            if (file.isDirectory) {
                exportTo(file, add(to, Doc.MIME_TYPE_DIR, file.name), meter, depth + 1)
            } else {
                val type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(file.extension.lowercase())
                    ?: "application/octet-stream"
                val target = add(to, type, file.name)
                file.inputStream().use { input ->
                    requireNotNull(resolver.openOutputStream(target, "w")).use { meter.copy(input, it) }
                }
            }
        }
    }

    @Command
    fun publish(invoke: Invoke) = perform(invoke, "导出失败，新建的目录可能不完整，原有文件未改动") {
        val args = invoke.parseArgs(Exchange::class.java)
        val tree = requireNotNull(selected())
        check(allowed(tree) && args.name.matches(Regex("DotMorn-[0-9a-f-]+")))
        val folder = local(args)
        val target = add(root(tree), Doc.MIME_TYPE_DIR, args.name)
        exportTo(folder, target, Budget(args), 0)
        JSObject().apply { put("name", args.name) }
    }

    // The wrapping key never leaves Android Keystore. The service purpose
    // is authenticated so a record for a different purpose cannot be opened.
    @Command
    fun protect(invoke: Invoke) = perform(invoke, "系统密钥不可用，请重新授权") {
        val args = invoke.parseArgs(Envelope::class.java)
        val alias = "app.dotmorn.access.sync.v1"
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        if (!store.containsAlias(alias) && !args.decrypt) {
            val spec = KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setKeySize(256)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build()
            KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
                init(spec)
                generateKey()
            }
        }
        val key = store.getKey(alias, null) as SecretKey
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        val data = Base64.decode(args.data, Base64.NO_WRAP)
        val purpose = args.purpose.toByteArray(Charsets.UTF_8)
        val result = if (args.decrypt) {
            check(data.size >= 28)
            cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, data, 0, 12))
            cipher.updateAAD(purpose)
            cipher.doFinal(data, 12, data.size - 12)
        } else {
            cipher.init(Cipher.ENCRYPT_MODE, key)
            cipher.updateAAD(purpose)
            check(cipher.iv.size == 12)
            cipher.iv + cipher.doFinal(data)
        }
        JSObject().apply { put("data", Base64.encodeToString(result, Base64.NO_WRAP)) }
    }
}
