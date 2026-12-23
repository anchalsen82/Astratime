package com.astratime.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.webkit.MimeTypeMap
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.io.IOException

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView

    @Volatile
    private var updateLockActive: Boolean = false

    private val notificationPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) {
            // React UI refreshes native status on focus/visibility
        }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        webView = WebView(this)
        setContentView(webView)

        val settings = webView.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.allowFileAccess = false
        settings.allowContentAccess = true
        settings.mediaPlaybackRequiresUserGesture = false
        settings.cacheMode = WebSettings.LOAD_DEFAULT
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW

        webView.addJavascriptInterface(AstraTimeBridge(this), "AstraTimeNative")
        webView.webViewClient = LocalAssetsWebViewClient()

        webView.loadUrl("https://$VIRTUAL_HOST/index.html")

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (updateLockActive) {
                    // Block back button while mandatory update popup is displayed
                    return
                }
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })

        requestPostNotificationsIfNeeded(forceSettingsFallback = false)
        // Re-sync alarms on launch in case the app was updated or permission just granted
        AlarmScheduler.rescheduleAllFromStorage(this)
        // Clean up any previously downloaded update APK once the new version is installed
        AppUpdater.cleanupOldApks(this)
    }

    fun setUpdateLock(locked: Boolean) {
        updateLockActive = locked
    }

    fun emitUpdateProgress(jsonPayload: String) {
        runOnUiThread {
            if (!::webView.isInitialized) return@runOnUiThread
            val quoted = JSONObject.quote(jsonPayload)
            webView.evaluateJavascript(
                "window.__kluUpdateProgress && window.__kluUpdateProgress($quoted);",
                null
            )
        }
    }

    fun requestPostNotificationsIfNeeded(forceSettingsFallback: Boolean) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
        val granted = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED
        if (granted) return

        if (shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS) || !forceSettingsFallback) {
            notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        } else {
            try {
                val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                    putExtra(Settings.EXTRA_APP_PACKAGE, packageName)
                }
                startActivity(intent)
            } catch (_: Exception) {
                notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        }
    }

    private inner class LocalAssetsWebViewClient : WebViewClient() {
        override fun shouldInterceptRequest(
            view: WebView,
            request: WebResourceRequest
        ): WebResourceResponse? {
            val url = request.url
            if (url.scheme != "https" || url.host != VIRTUAL_HOST) {
                return null
            }

            var path = url.path?.trimStart('/') ?: ""
            if (path.isEmpty() || path == "/") {
                path = "index.html"
            }

            // Serve built Vite files from app/src/main/assets/www/
            val assetPath = "www/$path"
            return openAssetResponse(assetPath)
                ?: if (!path.contains('.')) openAssetResponse("www/index.html") else null
        }

        override fun shouldOverrideUrlLoading(
            view: WebView,
            request: WebResourceRequest
        ): Boolean {
            val url = request.url
            if (url.host == VIRTUAL_HOST) return false
            // Open external links in system browser
            return try {
                startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url.toString())))
                true
            } catch (_: Exception) {
                false
            }
        }

        private fun openAssetResponse(assetPath: String): WebResourceResponse? {
            return try {
                val stream = assets.open(assetPath)
                val mimeType = resolveMimeType(assetPath)
                WebResourceResponse(mimeType, "UTF-8", stream)
            } catch (_: IOException) {
                null
            }
        }

        private fun resolveMimeType(path: String): String {
            return when {
                path.endsWith(".html", true) -> "text/html"
                path.endsWith(".js", true) || path.endsWith(".mjs", true) -> "application/javascript"
                path.endsWith(".css", true) -> "text/css"
                path.endsWith(".svg", true) -> "image/svg+xml"
                path.endsWith(".png", true) -> "image/png"
                path.endsWith(".jpg", true) || path.endsWith(".jpeg", true) -> "image/jpeg"
                path.endsWith(".webp", true) -> "image/webp"
                path.endsWith(".json", true) || path.endsWith(".webmanifest", true) -> "application/manifest+json"
                path.endsWith(".woff2", true) -> "font/woff2"
                path.endsWith(".woff", true) -> "font/woff"
                else -> {
                    val ext = MimeTypeMap.getFileExtensionFromUrl(path)
                    MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "application/octet-stream"
                }
            }
        }
    }

    companion object {
        private const val VIRTUAL_HOST = "appassets.androidplatform.net"
    }
}
