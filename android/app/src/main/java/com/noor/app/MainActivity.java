package com.noor.app;

import android.os.Bundle;
import android.view.View;
import androidx.activity.EdgeToEdge;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(com.noor.app.NoorUpdaterPlugin.class); // آلية تحديث التطبيق
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        // إزاحة المحتوى بعيدًا عن شريط الحالة وشريط التنقل وحواف الشاشة
        // (يمنع قصّ العناوين أسفل شريط حالة أندرويد)
        View content = findViewById(android.R.id.content);
        if (content != null) {
            ViewCompat.setOnApplyWindowInsetsListener(content, (view, windowInsets) -> {
                Insets insets = windowInsets.getInsets(
                        WindowInsetsCompat.Type.statusBars()
                                | WindowInsetsCompat.Type.navigationBars()
                                | WindowInsetsCompat.Type.displayCutout());
                view.setPadding(insets.left, insets.top, insets.right, insets.bottom);
                return WindowInsetsCompat.CONSUMED;
            });
            content.requestApplyInsets();
        }
    }
}
