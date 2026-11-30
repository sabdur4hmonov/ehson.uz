package uz.ehson.mobile

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.provider.Settings
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import org.json.JSONArray

class MainActivity : FlutterActivity() {
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "uz.ehson.mobile/prayer_widget")
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "supported" -> result.success(true)
                    "publish" -> {
                        PrayerWidget.store(
                            applicationContext,
                            call.argument<String>("city").orEmpty(),
                            call.argument<String>("label").orEmpty(),
                            call.argument<String>("empty").orEmpty(),
                            call.argument<List<Map<String, Any>>>("prayers").orEmpty(),
                        )
                        result.success(null)
                    }
                    else -> result.notImplemented()
                }
            }
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "uz.ehson.mobile/prayer_focus")
            .setMethodCallHandler { call, result ->
                val available = blockingAvailable()
                val store = getSharedPreferences(FocusOverlayService.focusStore, Context.MODE_PRIVATE)
                when (call.method) {
                    "blockingAvailable" -> result.success(available)
                    "choices" -> result.success(if (available) appChoices() else emptyList<Map<String, String>>())
                    "accessibilitySettings" -> {
                        if (available) startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
                        result.success(null)
                    }
                    "pending" -> {
                        val payload = store.getString("pending", null)
                        store.edit().remove("pending").apply()
                        result.success(payload)
                    }
                    "publish" -> {
                        if (available) {
                            val valid = appChoices().mapNotNull { it["id"] }.toSet()
                            val apps = call.argument<List<String>>("apps").orEmpty().toSet().intersect(valid)
                            val windows = call.argument<List<Map<String, Any>>>("windows").orEmpty()
                            store.edit().putStringSet("apps", apps)
                                .putString("windows", JSONArray(windows).toString())
                                .putString("title", call.argument<String>("title"))
                                .putString("open", call.argument<String>("open"))
                                .putString("skip", call.argument<String>("skip"))
                                .apply()
                        }
                        result.success(null)
                    }
                    else -> result.notImplemented()
                }
            }
    }

    @Suppress("DEPRECATION")
    private fun blockingAvailable() = try {
        packageManager.getServiceInfo(ComponentName(this, FocusOverlayService::class.java), 0)
        true
    } catch (_: PackageManager.NameNotFoundException) {
        false
    }

    @Suppress("DEPRECATION")
    private fun appChoices(): List<Map<String, String>> {
        val launcher = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        return packageManager.queryIntentActivities(launcher, 0)
            .map { it.activityInfo.applicationInfo }
            .filter { it.packageName != packageName && (it.flags and ApplicationInfo.FLAG_SYSTEM) == 0 }
            .distinctBy { it.packageName }
            .map { mapOf("id" to it.packageName, "name" to it.loadLabel(packageManager).toString()) }
            .sortedBy { it["name"] }
    }
}
