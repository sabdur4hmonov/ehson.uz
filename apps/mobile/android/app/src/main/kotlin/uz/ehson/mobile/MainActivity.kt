package uz.ehson.mobile

import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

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
    }
}
