# Flutter R8 / ProGuard keep rules for SuprO by Aisology
-keep class io.flutter.app.** { *; }
-keep class io.flutter.plugin.** { *; }
-keep class io.flutter.util.** { *; }
-keep class io.flutter.view.** { *; }
-keep class io.flutter.embedding.** { *; }
-dontwarn io.flutter.embedding.**

# Google Play Services / Google Maps / Location
-keep class com.google.android.gms.** { *; }
-dontwarn com.google.android.gms.**

# WebView JS Bridge & speech/biometric plugins
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class androidx.biometric.** { *; }
-dontwarn com.google.errorprone.annotations.**
-dontwarn javax.annotation.**
