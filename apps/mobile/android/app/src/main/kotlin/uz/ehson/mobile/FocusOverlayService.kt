package uz.ehson.mobile

import android.accessibilityservice.AccessibilityService
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.graphics.Color
import android.graphics.PixelFormat
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject

class FocusOverlayService : AccessibilityService(), SharedPreferences.OnSharedPreferenceChangeListener {
    private val timer = Handler(Looper.getMainLooper())
    private val refresh = Runnable { update() }
    private val storage by lazy { getSharedPreferences(focusStore, Context.MODE_PRIVATE) }
    private val manager by lazy { getSystemService(WindowManager::class.java) }
    private var foreground: String? = null
    private var overlay: View? = null
    private var windowKey: String? = null
    private var skippedUntil = 0L

    override fun onServiceConnected() {
        storage.registerOnSharedPreferenceChangeListener(this)
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent) {
        if (event.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return
        foreground = event.packageName?.toString()
        update()
    }

    override fun onSharedPreferenceChanged(preferences: SharedPreferences, key: String?) {
        if (key == "windows" || key == "apps") update()
    }

    override fun onInterrupt() {
        timer.removeCallbacks(refresh)
        foreground = null
        removeOverlay()
    }

    override fun onDestroy() {
        storage.unregisterOnSharedPreferenceChangeListener(this)
        onInterrupt()
        super.onDestroy()
    }

    private fun update() {
        timer.removeCallbacks(refresh)
        val packages = storage.getStringSet("apps", emptySet()).orEmpty()
        val current = foreground
        if (current == null || current == packageName || current !in packages) {
            removeOverlay()
            return
        }
        val now = System.currentTimeMillis()
        val rows = JSONArray(storage.getString("windows", "[]"))
        val windows = (0 until rows.length()).mapNotNull { rows.optJSONObject(it) }
            .filter { it.optLong("end") > now }
        val active = windows.firstOrNull { it.optLong("at") <= now }
        if (active == null || skippedUntil > now) {
            removeOverlay()
            windows.firstOrNull()?.let { next ->
                val boundary = maxOf(next.optLong("at"), skippedUntil)
                timer.postDelayed(refresh, maxOf(1L, boundary - now))
            }
            return
        }
        val payload = active.optString("payload")
        if (overlay == null || windowKey != payload) showOverlay(active, payload)
        timer.postDelayed(refresh, maxOf(1L, active.optLong("end") - now))
    }

    private fun showOverlay(window: JSONObject, payload: String) {
        removeOverlay()
        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(38, 28, 38, 28)
            setBackgroundColor(Color.rgb(21, 55, 43))
        }
        val name = TextView(this).apply {
            gravity = Gravity.CENTER
            text = storage.getString("title", "Namoz vaqti")
            textSize = 22f
            setTextColor(Color.WHITE)
        }
        val prayer = TextView(this).apply {
            gravity = Gravity.CENTER
            text = window.optString("prayer")
            textSize = 28f
            setTextColor(Color.WHITE)
        }
        val open = Button(this).apply {
            text = storage.getString("open", "ehson.uz ni ochish")
            setOnClickListener {
                storage.edit().putString("pending", payload).apply()
                startActivity(Intent(this@FocusOverlayService, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                removeOverlay()
            }
        }
        val skip = Button(this).apply {
            text = storage.getString("skip", "Hozircha o‘tkazib yuborish")
            setOnClickListener {
                skippedUntil = window.optLong("end")
                update()
            }
        }
        container.addView(name)
        container.addView(prayer)
        container.addView(open)
        container.addView(skip)
        val layout = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY, WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.OPAQUE,
        )
        val windowManager = manager ?: return
        try {
            windowManager.addView(container, layout)
        } catch (_: WindowManager.BadTokenException) {
            return
        }
        overlay = container
        windowKey = payload
    }

    private fun removeOverlay() {
        overlay?.let { if (it.isAttachedToWindow) manager?.removeView(it) }
        overlay = null
        windowKey = null
    }

    companion object {
        const val focusStore = "prayer_focus"
    }
}
