package app.yotrip

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.ui.graphics.toArgb
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

class WebActivity : ComponentActivity() {
    private val home = Uri.parse(BuildConfig.WEB_APP_URL)
    private lateinit var webView: WebView
    private var uploadResult: ValueCallback<Array<Uri>>? = null
    private val chooseFile = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val files = WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data)
            ?.filter { it.scheme == "content" }?.toTypedArray()
        uploadResult?.onReceiveValue(files?.takeIf { it.isNotEmpty() })
        uploadResult = null
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val screen = FrameLayout(this).apply { setBackgroundColor(OWVisual.bg.toArgb()) }
        val offline = makeOfflineMessage()
        webView = WebView(this).apply {
            setBackgroundColor(OWVisual.bg.toArgb())
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                allowFileAccess = false
                mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            }
            CookieManager.getInstance().setAcceptThirdPartyCookies(this, false)
            webViewClient = navigationClient(offline)
            webChromeClient = uploadClient()
        }

        val matchParent = ViewGroup.LayoutParams.MATCH_PARENT
        screen.addView(webView, FrameLayout.LayoutParams(matchParent, matchParent))
        screen.addView(offline, FrameLayout.LayoutParams(matchParent, matchParent))
        WindowCompat.setDecorFitsSystemWindows(window, false)
        WindowCompat.getInsetsController(window, screen).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }
        ViewCompat.setOnApplyWindowInsetsListener(screen) { view, insets ->
            val padding = insets.getInsets(WindowInsetsCompat.Type.systemBars() or
                WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            view.setPadding(padding.left, padding.top, padding.right, padding.bottom)
            insets
        }
        setContentView(screen)
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (offline.isShown) {
                    backOrBackground()
                    return
                }
                // Reuse the page's Escape handling for its active dialog before navigating the browser history.
                webView.evaluateJavascript("!document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))") { handled ->
                    if (handled != "true" && !isFinishing && !isDestroyed) backOrBackground()
                }
            }
        })
        if (savedInstanceState == null || webView.restoreState(savedInstanceState) == null) {
            webView.loadUrl(home.toString())
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        webView.saveState(outState)
        super.onSaveInstanceState(outState)
    }

    override fun onDestroy() {
        uploadResult?.onReceiveValue(null)
        uploadResult = null
        (webView.parent as? FrameLayout)?.removeView(webView)
        webView.destroy()
        super.onDestroy()
    }

    private fun backOrBackground() {
        if (webView.canGoBack()) webView.goBack() else moveTaskToBack(true)
    }

    private fun makeOfflineMessage() = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        gravity = Gravity.CENTER
        val padding = (24 * resources.displayMetrics.density).toInt()
        setPadding(padding, padding, padding, padding)
        setBackgroundColor(OWVisual.bg.toArgb())
        isClickable = true
        visibility = View.GONE
        addView(TextView(context).apply {
            setText(R.string.web_unavailable)
            setTextColor(OWVisual.ink.toArgb())
            textSize = 17f
            gravity = Gravity.CENTER
        })
        addView(Button(context).apply {
            setText(R.string.web_retry)
            setOnClickListener {
                val previous = webView.url?.let(Uri::parse)
                webView.loadUrl(if (previous != null && isYoTrip(previous)) previous.toString() else home.toString())
            }
        })
    }

    private fun navigationClient(offline: View) = object : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val url = request.url
            if (!request.isForMainFrame || isYoTrip(url)) return false
            if (request.hasGesture() && url.scheme in setOf("https", "http")) {
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE))
                } catch (_: ActivityNotFoundException) {
                    // Keep YoTrip open on devices without a browser.
                }
            }
            return true
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (request.isForMainFrame) offline.visibility = View.VISIBLE
        }

        override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
            if (request.isForMainFrame && response.statusCode >= 500) offline.visibility = View.VISIBLE
        }

        override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
            offline.visibility = View.GONE
        }
    }

    private fun uploadClient() = object : WebChromeClient() {
        override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
            uploadResult?.onReceiveValue(null)
            uploadResult = callback
            try {
                chooseFile.launch(params.createIntent())
            } catch (_: ActivityNotFoundException) {
                uploadResult = null
                callback.onReceiveValue(null)
            }
            return true
        }
    }

    private fun isYoTrip(uri: Uri): Boolean = uri.scheme == home.scheme &&
        uri.host.equals(home.host, ignoreCase = true) && effectivePort(uri) == effectivePort(home)

    private fun effectivePort(uri: Uri): Int = when {
        uri.port != -1 -> uri.port
        uri.scheme == "https" -> 443
        else -> 80
    }
}
