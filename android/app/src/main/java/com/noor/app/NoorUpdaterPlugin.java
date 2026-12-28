package com.noor.app;

import android.content.Intent;
import android.net.Uri;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;

/**
 * فتح مثبّت تحديث التطبيق (APK) — جزء من آلية التحديث التلقائي من GitHub.
 * الملف يُنزَّل مسبقًا بواسطة Capacitor Filesystem إلى مجلد الكاش،
 * ثم يُشارَك عبر FileProvider ويُفتح محرّر التثبيت الرسمي (يضغط المستخدم «تثبيت»).
 */
@CapacitorPlugin(name = "NoorUpdater")
public class NoorUpdaterPlugin extends Plugin {

    @PluginMethod
    public void install(PluginCall call) {
        String path = call.getString("path");
        if (path == null || path.isEmpty()) {
            call.reject("path is required");
            return;
        }

        File apk = new File(path);
        if (!apk.exists()) {
            call.reject("update file not found: " + path);
            return;
        }

        try {
            Uri uri = FileProvider.getUriForFile(
                    getContext(),
                    getContext().getPackageName() + ".fileprovider",
                    apk);

            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(uri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);

            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("cannot open installer: " + e.getMessage());
        }
    }
}
