package com.astratime.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.webkit.WebResourceError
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

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView

    @Volatile
    private var updateLockActive: Boolean = false

    private val notificationPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) {
            // React UI refreshes native status on focus/visibility
        }

    private fun isNetworkConnected(): Boolean {
        return try {
            val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
            val network = cm.activeNetwork ?: return false
            val caps = cm.getNetworkCapabilities(network) ?: return false
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
        } catch (_: Exception) {
            false
        }
    }

    private fun applyCachePolicy() {
        val online = isNetworkConnected()
        if (updateLockActive) {
            // Never serve stale cached content when an update is required.
            webView.settings.cacheMode = if (online) WebSettings.LOAD_NO_CACHE else WebSettings.LOAD_CACHE_ONLY
        } else {
            // Once up to date, keep full offline timetable caching when disconnected.
            webView.settings.cacheMode = if (online) WebSettings.LOAD_DEFAULT else WebSettings.LOAD_CACHE_ELSE_NETWORK
        }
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
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW

        webView.addJavascriptInterface(AstraTimeBridge(this), "AstraTimeNative")
        webView.webViewClient = LiveAppWebViewClient()

        // Fail-closed on Frame 0: lock immediately before WebView boots if SharedPreferences
        // already recorded a newer required version.
        updateLockActive = AppUpdater.isOutdatedBySavedPrefs(this)
        if (updateLockActive) {
            webView.clearCache(false)
        }
        applyCachePolicy()

        if (updateLockActive && !isNetworkConnected()) {
            showFailClosedOfflineScreen()
        } else {
            webView.loadUrl(LIVE_APP_URL)
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (updateLockActive || AppUpdater.isOutdatedBySavedPrefs(this@MainActivity)) {
                    // Strictly block back button until the latest version is installed & verified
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
        // Clean up any previously downloaded legacy APK cache
        AppUpdater.cleanupOldApks(this)
        // Immediately verify latest required version directly from Firebase Firestore in Kotlin
        AppUpdater.checkFirestoreRequiredVersion(this)
    }

    override fun onResume() {
        super.onResume()
        if (AppUpdater.isOutdatedBySavedPrefs(this)) {
            updateLockActive = true
        }
        applyCachePolicy()
        if (updateLockActive && !isNetworkConnected()) {
            showFailClosedOfflineScreen()
        }
        AppUpdater.checkFirestoreRequiredVersion(this)
    }

    fun setUpdateLock(locked: Boolean) {
        updateLockActive = locked || AppUpdater.isOutdatedBySavedPrefs(this)
        runOnUiThread {
            if (::webView.isInitialized) {
                applyCachePolicy()
            }
        }
    }

    fun clearWebViewCache() {
        runOnUiThread {
            if (::webView.isInitialized) {
                webView.clearCache(true)
            }
        }
    }

    fun emitNativeVersionLock(jsonPayload: String) {
        runOnUiThread {
            if (!::webView.isInitialized) return@runOnUiThread
            webView.clearCache(false)
            applyCachePolicy()
            val quoted = JSONObject.quote(jsonPayload)
            webView.evaluateJavascript(
                "window.__kluNativeVersionLock && window.__kluNativeVersionLock($quoted);",
                null
            )
        }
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

    private fun showFailClosedOfflineScreen() {
        val html = """
            <!doctype html>
            <html lang="en">
            <head>
              <meta charset="utf-8"/>
              <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"/>
              <style>
                html,body{margin:0;height:100%;font-family:system-ui,-apple-system,sans-serif;background:linear-gradient(180deg,#4c3291,#40287d,#341f68);color:#fff;display:flex;align-items:center;justify-content:center;padding:28px;box-sizing:border-box;text-align:center}
                .card{max-width:340px;width:100%}
                h1{font-size:34px;line-height:1.1;margin:0 0 14px;font-weight:800;letter-spacing:-0.02em}
                p{font-size:15px;line-height:1.55;color:#dfd5f7;margin:0 0 28px}
                button{width:100%;min-height:54px;border:0;border-radius:14px;background:#fff;color:#3c247a;font-size:16px;font-weight:700;cursor:pointer}
              </style>
            </head>
            <body>
              <div class="card">
                <h1>New Update Available</h1>
                <p>Connect to Wi-Fi or mobile data to load the latest version of KLU Time. Access stays locked until updated.</p>
                <button onclick="window.location.replace('$LIVE_APP_URL')">Retry Update</button>
              </div>
            </body>
            </html>
        """.trimIndent()
        webView.loadDataWithBaseURL(LIVE_APP_URL, html, "text/html", "UTF-8", null)
    }

    private inner class LiveAppWebViewClient : WebViewClient() {
        override fun shouldOverrideUrlLoading(
            view: WebView,
            request: WebResourceRequest
        ): Boolean {
            val url = request.url
            if (url.scheme == "https" && url.host.equals(LIVE_APP_HOST, ignoreCase = true)) {
                return false
            }
            // Keep trusted KLU Time origin isolated; open all external links in system browser.
            return try {
                startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url.toString())))
                true
            } catch (_: Exception) {
                true
            }
        }

        override fun onReceivedError(
            view: WebView,
            request: WebResourceRequest,
            error: WebResourceError
        ) {
            if (request.isForMainFrame) {
                // Never fall back to an older bundled snapshot when an update cannot be loaded.
                showFailClosedOfflineScreen()
            }
        }

        override fun onReceivedHttpError(
            view: WebView,
            request: WebResourceRequest,
            errorResponse: WebResourceResponse
        ) {
            if (request.isForMainFrame && errorResponse.statusCode >= 400) {
                showFailClosedOfflineScreen()
            }
        }
    }

    companion object {
        private const val LIVE_APP_HOST = "ais-pre-brhujnz6xn7qlgotmlxcwi-309366682698.asia-southeast1.run.app"
        private const val LIVE_APP_URL = "https://$LIVE_APP_HOST/"
    }
}
