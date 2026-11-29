package uz.ehson.mobile

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import org.json.JSONArray
import org.json.JSONException

class PrayerWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        refresh(context)
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        when (intent.action) {
            refreshAction, Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_TIME_CHANGED,
            Intent.ACTION_TIMEZONE_CHANGED, Intent.ACTION_MY_PACKAGE_REPLACED -> refresh(context)
        }
    }

    override fun onDisabled(context: Context) {
        context.getSystemService(AlarmManager::class.java)?.cancel(nextUpdate(context))
    }

    companion object {
        private const val storeName = "prayer_widget"
        private const val refreshAction = "uz.ehson.mobile.PRAYER_WIDGET_REFRESH"
        private val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT

        fun store(context: Context, city: String, label: String, empty: String, prayers: List<Map<String, Any>>) {
            val store = context.getSharedPreferences(storeName, Context.MODE_PRIVATE)
            store.edit()
                .putString("city", city)
                .putString("label", label)
                .putString("empty", empty)
                .putString("prayers", JSONArray(prayers).toString())
                .apply()
            refresh(context)
        }

        private fun nextUpdate(context: Context) = PendingIntent.getBroadcast(
            context, 1, Intent(context, PrayerWidget::class.java).setAction(refreshAction), flags,
        )

        private fun refresh(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(ComponentName(context, PrayerWidget::class.java))
            if (ids.isEmpty()) return

            val store = context.getSharedPreferences(storeName, Context.MODE_PRIVATE)
            val saved = try {
                JSONArray(store.getString("prayers", "[]"))
            } catch (_: JSONException) {
                JSONArray()
            }
            val now = System.currentTimeMillis()
            val next = (0 until saved.length()).mapNotNull { saved.optJSONObject(it) }
                .filter { it.optLong("at") > now }
                .minByOrNull { it.optLong("at") }
            val widget = RemoteViews(context.packageName, R.layout.prayer_widget)
            widget.setTextViewText(
                R.id.prayer_widget_label,
                store.getString("label", context.getString(R.string.prayer_widget_label)),
            )
            val title = if (next == null) {
                store.getString("empty", context.getString(R.string.prayer_widget_empty))
            } else {
                "${next.optString("prayer")} · ${next.optString("time")}"
            }
            widget.setTextViewText(R.id.prayer_widget_next, title)
            widget.setTextViewText(R.id.prayer_widget_city, if (next == null) "" else store.getString("city", ""))
            widget.setOnClickPendingIntent(
                R.id.prayer_widget_card,
                PendingIntent.getActivity(context, 0, Intent(context, MainActivity::class.java), flags),
            )
            manager.updateAppWidget(ids, widget)

            val alarm = context.getSystemService(AlarmManager::class.java) ?: return
            val update = nextUpdate(context)
            if (next == null) {
                alarm.cancel(update)
            } else {
                alarm.set(AlarmManager.RTC, next.optLong("at") + 1000, update)
            }
        }
    }
}
