package vn.fitai.healthconnect

import android.app.Activity
import android.os.Bundle
import android.widget.TextView

class HealthPermissionsRationaleActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(TextView(this).apply {
            text = "FitAI chỉ đọc số bước, phiên tập, cân nặng và phiên ngủ để tổng hợp dữ liệu theo ngày. Khi bạn đăng nhập và cấp quyền, dữ liệu được tự đồng bộ lên tài khoản FitAI khi bạn mở ứng dụng; bạn cũng có thể chủ động bấm Đồng bộ ngay. FitAI không đọc dữ liệu khác và không đồng bộ nền. Bạn có thể thu hồi quyền bất kỳ lúc nào trong cài đặt Health Connect."
            textSize = 18f
            setPadding(40, 40, 40, 40)
        })
    }
}
