# Keep AndroidBridge JavascriptInterface methods intact
-keepclassmembers class com.retroplatformer.arcade.MainActivity$AndroidBridge {
    @android.webkit.JavascriptInterface <methods>;
}
