# 本工程不启用代码压缩；仅保留 JavaScript 接口的可读性说明。
# 若日后开启 minify，需保留被 @JavascriptInterface 标注的方法名。
-keepclassmembers class com.yuanbao.randomizer.MainActivity$Bridge {
    @android.webkit.JavascriptInterface <methods>;
}
