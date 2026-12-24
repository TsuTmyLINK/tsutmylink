package com.tsumind.tmylink

import io.flutter.embedding.engine.plugins.FlutterPlugin
import io.flutter.plugin.common.MethodChannel

// Đăng ký kênh DeviceKey.CHANNEL cho mọi engine: giao diện và engine nền của WorkManager (đồng bộ nền chế độ Đơn vị, TT5 B3c). Engine
// nền không có activity nên `authenticate` trả "chưa hỗ trợ"; ở giao diện MainActivity thay bộ xử lý của kênh để hỏi được màn khoá.
class DeviceKeyPlugin : FlutterPlugin {
    private var channel: MethodChannel? = null

    override fun onAttachedToEngine(binding: FlutterPlugin.FlutterPluginBinding) {
        val key = DeviceKey(binding.applicationContext)
        channel = MethodChannel(binding.binaryMessenger, DeviceKey.CHANNEL).apply {
            setMethodCallHandler { call, result -> key.handle(call, result) }
        }
    }

    override fun onDetachedFromEngine(binding: FlutterPlugin.FlutterPluginBinding) {
        channel?.setMethodCallHandler(null)
        channel = null
    }
}
