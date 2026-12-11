# R8 keep rules for the release build (minifyEnabled true in build.gradle).
#
# Most rules come from the libraries themselves (consumer rules): Capacitor keeps every
# Plugin subclass and its @PluginMethod methods (plugins are loaded by class name from
# capacitor.plugins.json and called by reflection), and AdMob, Play Billing and Play Games
# ship their own. The rules below cover the app's own code and are a safety net.

# Keep line numbers so crash reports in Play Console point at the right line once deobfuscated.
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile

# Capacitor reads plugin names and method types from annotations at runtime.
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod

# The app's own Capacitor plugin (Google Play Games), registered in MainActivity.
-keep class io.github.theaob.gamedevstudio.PlayGamesPlugin { *; }

# Capacitor's bridge: the WebView calls into it through @JavascriptInterface methods.
-keep class com.getcapacitor.** { *; }
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# Plugin libraries bundled through capacitor.build.gradle. Their classes are looked up by name
# from capacitor.plugins.json, so keep them whole rather than rely on each library's rules.
-keep class com.getcapacitor.community.admob.** { *; }
-keep class com.capacitorjs.plugins.** { *; }
-keep class ee.forgr.nativepurchases.** { *; }
