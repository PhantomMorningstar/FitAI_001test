package vn.fitai.healthconnect

import android.os.Bundle
import android.text.InputType
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.request.AggregateGroupByPeriodRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import com.google.firebase.FirebaseApp
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.SetOptions
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.tasks.await
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.launch
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.Period
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import kotlin.math.roundToInt

private const val AUTO_SYNC_THROTTLE_MS = 15 * 60 * 1000L
private const val SYNC_PREFERENCES = "health_connect_sync"
private const val HEALTH_CONNECT_PROVIDER_PACKAGE_NAME = "com.google.android.apps.healthdata"

private val requiredHealthPermissions = setOf(
    HealthPermission.getReadPermission(StepsRecord::class),
    HealthPermission.getReadPermission(ExerciseSessionRecord::class),
    HealthPermission.getReadPermission(WeightRecord::class),
    HealthPermission.getReadPermission(SleepSessionRecord::class)
)

private data class DailyHealth(
    var steps: Long = 0,
    val exerciseIntervals: MutableList<Pair<Instant, Instant>> = mutableListOf(),
    var weightKg: Double? = null,
    var weightTime: Instant? = null,
    val sleepIntervals: MutableList<Pair<Instant, Instant>> = mutableListOf()
)

class MainActivity : ComponentActivity() {
    private lateinit var status: TextView
    private lateinit var email: EditText
    private lateinit var password: EditText
    private var firebaseAuth: FirebaseAuth? = null
    private var firestore: FirebaseFirestore? = null
    private var healthClient: HealthConnectClient? = null
    private var syncButton: Button? = null
    private var authStateListener: FirebaseAuth.AuthStateListener? = null
    private var activityResumed = false
    private var syncInProgress = false
    private val lastAutoSyncAttemptAt = mutableMapOf<String, Long>()

    private val requestHealthPermissions =
        registerForActivityResult(PermissionController.createRequestPermissionResultContract()) {
            lifecycleScope.launch {
                try {
                    val granted = healthClient?.permissionController?.getGrantedPermissions().orEmpty()
                    if (granted.containsAll(requiredHealthPermissions)) {
                        showStatus("Đã cấp đủ quyền. FitAI sẽ tự đồng bộ khi ứng dụng đang mở.")
                        maybeAutoSync()
                    } else {
                        showStatus("Chưa đủ quyền Health Connect. FitAI cần đủ 4 quyền đọc để đồng bộ.")
                    }
                } catch (error: Exception) {
                    showStatus("Không thể kiểm tra quyền Health Connect: ${error.localizedMessage ?: "lỗi không xác định"}.")
                }
            }
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(32, 32, 32, 32)
        }
        val scroll = ScrollView(this).apply { addView(root) }
        setContentView(scroll)
        root.addView(TextView(this).apply {
            text = "FitAI Health Connect"
            textSize = 24f
        })
        root.addView(TextView(this).apply {
            text = "FitAI chỉ đọc số bước, phiên tập, cân nặng và phiên ngủ sau khi bạn cấp quyền. Khi đã đăng nhập và cấp đủ quyền, dữ liệu sẽ tự đồng bộ khi bạn mở lại ứng dụng. FitAI không đồng bộ nền."
            textSize = 16f
            setPadding(0, 16, 0, 20)
        })
        email = input(root, "Email tài khoản FitAI", InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS)
        password = input(root, "Mật khẩu", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD)
        button(root, "Đăng nhập") { signIn(false) }
        button(root, "Tạo tài khoản") { signIn(true) }
        button(root, "Đăng xuất") {
            firebaseAuth?.signOut()
            showStatus("Đã đăng xuất khỏi tài khoản FitAI.")
        }
        button(root, "Cấp quyền Health Connect") { requestHealthPermission() }
        syncButton = button(root, "Đồng bộ ngay") { syncNow() }
        status = TextView(this).apply {
            textSize = 15f
            setPadding(0, 20, 0, 12)
            text = "Đăng nhập và cấp quyền để tự đồng bộ khi mở ứng dụng."
        }
        root.addView(status)

        if (FirebaseApp.getApps(this).isEmpty()) {
            showStatus("Thiếu cấu hình Firebase: thêm android/app/google-services.json theo README rồi cài lại ứng dụng.")
            return
        }
        firebaseAuth = FirebaseAuth.getInstance()
        firestore = FirebaseFirestore.getInstance()
        val listener = FirebaseAuth.AuthStateListener { auth ->
            if (activityResumed && auth.currentUser != null) maybeAutoSync()
        }
        authStateListener = listener
        firebaseAuth?.addAuthStateListener(listener)
        val providerStatus = HealthConnectClient.getSdkStatus(this, HEALTH_CONNECT_PROVIDER_PACKAGE_NAME)
        if (providerStatus == HealthConnectClient.SDK_UNAVAILABLE) {
            showStatus("Health Connect không khả dụng trên thiết bị này. Cần Android 9 trở lên và ứng dụng Health Connect tương thích.")
        } else if (providerStatus == HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) {
            showStatus("Cài đặt hoặc cập nhật Health Connect từ Google Play, sau đó mở lại ứng dụng.")
        } else {
            healthClient = HealthConnectClient.getOrCreate(this)
            showStatus("Sẵn sàng. Health Connect chỉ có dữ liệu nếu ứng dụng khác đã ghi dữ liệu vào đó.")
        }
    }

    override fun onResume() {
        super.onResume()
        activityResumed = true
        maybeAutoSync()
    }

    override fun onPause() {
        activityResumed = false
        super.onPause()
    }

    override fun onDestroy() {
        authStateListener?.let { listener -> firebaseAuth?.removeAuthStateListener(listener) }
        super.onDestroy()
    }

    private fun input(parent: LinearLayout, hintText: String, type: Int): EditText {
        return EditText(this).apply {
            hint = hintText
            inputType = type
            parent.addView(this, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        }
    }

    private fun button(parent: LinearLayout, title: String, action: () -> Unit): Button {
        val button = Button(this).apply {
            text = title
            setOnClickListener { action() }
        }
        parent.addView(button, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        return button
    }

    private fun showStatus(message: String) {
        if (::status.isInitialized) status.text = message
    }

    private fun signIn(createAccount: Boolean) {
        val auth = firebaseAuth
        val emailValue = email.text.toString().trim()
        val passwordValue = password.text.toString()
        if (auth == null || emailValue.isBlank() || passwordValue.isBlank()) {
            showStatus("Cấu hình Firebase hoặc email/mật khẩu chưa sẵn sàng.")
            return
        }
        showStatus(if (createAccount) "Đang tạo tài khoản..." else "Đang đăng nhập...")
        lifecycleScope.launch {
            try {
                if (createAccount) auth.createUserWithEmailAndPassword(emailValue, passwordValue).await()
                else auth.signInWithEmailAndPassword(emailValue, passwordValue).await()
                showStatus("Đã đăng nhập. FitAI sẽ tự đồng bộ khi ứng dụng đang mở và đã được cấp quyền Health Connect.")
            } catch (error: Exception) {
                showStatus("Không thể xác thực Firebase (${error.localizedMessage ?: "lỗi không xác định"}).")
            }
        }
    }

    private fun requestHealthPermission() {
        val client = healthClient
        if (client == null) {
            showStatus("Health Connect chưa sẵn sàng trên thiết bị.")
            return
        }
        lifecycleScope.launch {
            try {
                val granted = client.permissionController.getGrantedPermissions()
                requestHealthPermissions.launch(requiredHealthPermissions - granted)
            } catch (error: Exception) {
                showStatus("Không thể kiểm tra quyền Health Connect: ${error.localizedMessage ?: "lỗi không xác định"}.")
            }
        }
    }

    private fun maybeAutoSync() {
        if (!activityResumed || syncInProgress) return
        val uid = firebaseAuth?.currentUser?.uid ?: return
        val now = System.currentTimeMillis()
        val lastSuccessfulSync = getSharedPreferences(SYNC_PREFERENCES, MODE_PRIVATE)
            .getLong("last_success_$uid", 0L)
        if (now - lastSuccessfulSync < AUTO_SYNC_THROTTLE_MS) {
            val lastSyncLabel = DateTimeFormatter.ofPattern("HH:mm, dd/MM")
                .withZone(ZoneId.systemDefault())
                .format(Instant.ofEpochMilli(lastSuccessfulSync))
            showStatus("Dữ liệu đã được đồng bộ lúc $lastSyncLabel. FitAI kiểm tra lại tối đa mỗi 15 phút khi bạn mở ứng dụng.")
            return
        }
        val lastAttempt = lastAutoSyncAttemptAt[uid] ?: 0L
        if (now - lastAttempt < AUTO_SYNC_THROTTLE_MS) {
            return
        }
        lastAutoSyncAttemptAt[uid] = now
        syncNow(automatic = true)
    }

    private fun syncNow(automatic: Boolean = false) {
        if (syncInProgress) {
            if (!automatic) showStatus("Đang đồng bộ dữ liệu. Vui lòng đợi hoàn tất.")
            return
        }
        val user = firebaseAuth?.currentUser
        val client = healthClient
        val database = firestore
        if (user == null || client == null || database == null) {
            showStatus("Hãy đăng nhập và xác nhận Health Connect khả dụng trước khi đồng bộ.")
            return
        }
        syncInProgress = true
        syncButton?.isEnabled = false
        showStatus(if (automatic) {
            "Đang tự đồng bộ dữ liệu Health Connect..."
        } else {
            "Đang kiểm tra quyền và đồng bộ dữ liệu 30 ngày..."
        })
        lifecycleScope.launch {
            try {
                val granted = client.permissionController.getGrantedPermissions()
                if (!granted.containsAll(requiredHealthPermissions)) {
                    showStatus("Chưa đủ quyền Health Connect. Chọn Cấp quyền Health Connect để đồng bộ các dữ liệu đã chọn.")
                    return@launch
                }
                val entries = readDailyHealth(client)
                if (firebaseAuth?.currentUser?.uid != user.uid) {
                    showStatus("Tài khoản đã thay đổi trong lúc đồng bộ. Không ghi dữ liệu.")
                    return@launch
                }
                val batch = database.batch()
                for ((dateKey, daily) in entries) {
                    val reference = database.collection("healthConnectEntries")
                        .document("${user.uid}_$dateKey")
                    batch.set(
                        reference,
                        mapOf(
                            "ownerId" to user.uid,
                            "dateKey" to dateKey,
                            "steps" to daily.steps.coerceIn(0, 100000),
                            "activeMinutes" to dailyActiveMinutes(daily),
                            "weightKg" to daily.weightKg,
                            "sleepHours" to dailySleepHours(daily),
                            "source" to "health_connect",
                            "updatedAt" to FieldValue.serverTimestamp()
                        ),
                        SetOptions.merge()
                    )
                }
                if (firebaseAuth?.currentUser?.uid != user.uid) {
                    showStatus("Tài khoản đã thay đổi trong lúc đồng bộ. Không ghi dữ liệu.")
                    return@launch
                }
                batch.commit().await()
                val syncedAt = System.currentTimeMillis()
                getSharedPreferences(SYNC_PREFERENCES, MODE_PRIVATE).edit()
                    .putLong("last_success_${user.uid}", syncedAt)
                    .apply()
                val syncType = if (automatic) "tự động" else "thủ công"
                showStatus("Đã đồng bộ $syncType ${entries.size} ngày Health Connect. Lần mở ứng dụng tiếp theo sẽ kiểm tra dữ liệu mới.")
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: Exception) {
                showStatus("Đồng bộ thất bại (${error.localizedMessage ?: "lỗi không xác định"}). Kiểm tra mạng, quyền Health Connect và Firestore Rules.")
            } finally {
                syncInProgress = false
                syncButton?.isEnabled = true
            }
        }
    }

    private suspend fun readDailyHealth(client: HealthConnectClient): Map<String, DailyHealth> {
        val zone = ZoneId.systemDefault()
        val today = LocalDate.now(zone)
        val firstDay = today.minusDays(29)
        val start = firstDay.atStartOfDay(zone).toInstant()
        val end = today.plusDays(1).atStartOfDay(zone).toInstant()
        val localStart = firstDay.atStartOfDay()
        val localEnd = today.plusDays(1).atStartOfDay()
        val byDate = (0L..29L).associate { offset ->
            firstDay.plusDays(offset).format(DateTimeFormatter.ISO_LOCAL_DATE) to DailyHealth()
        }.toMutableMap()
        val range = TimeRangeFilter.between(start, end)
        val localRange = TimeRangeFilter.between(localStart, localEnd)

        client.aggregateGroupByPeriod(
            AggregateGroupByPeriodRequest(
                metrics = setOf(StepsRecord.COUNT_TOTAL),
                timeRangeFilter = localRange,
                timeRangeSlicer = Period.ofDays(1)
            )
        ).forEach { group ->
            val key = group.startTime.toLocalDate().format(DateTimeFormatter.ISO_LOCAL_DATE)
            byDate[key]?.steps = group.result[StepsRecord.COUNT_TOTAL] ?: 0L
        }

        readAll<ExerciseSessionRecord>(client, range).forEach { session ->
            addExerciseInterval(byDate, session.startTime, session.endTime, zone)
        }
        readAll<WeightRecord>(client, range).forEach { record ->
            val key = record.time.atZone(zone).toLocalDate().format(DateTimeFormatter.ISO_LOCAL_DATE)
            val current = byDate[key] ?: return@forEach
            val previousTime = current.weightTime
            if (previousTime == null || record.time > previousTime) {
                current.weightKg = record.weight.inKilograms
                current.weightTime = record.time
            }
        }
        readAll<SleepSessionRecord>(client, range).forEach { record ->
            val key = record.endTime.atZone(zone).toLocalDate().format(DateTimeFormatter.ISO_LOCAL_DATE)
            byDate[key]?.sleepIntervals?.add(record.startTime to record.endTime)
        }
        return byDate.toSortedMap()
    }

    private suspend inline fun <reified T : androidx.health.connect.client.records.Record> readAll(
        client: HealthConnectClient,
        range: TimeRangeFilter
    ): List<T> {
        val records = mutableListOf<T>()
        var pageToken: String? = null
        do {
            val response = client.readRecords(
                ReadRecordsRequest(
                    recordType = T::class,
                    timeRangeFilter = range,
                    pageSize = 1000,
                    pageToken = pageToken
                )
            )
            records += response.records
            pageToken = response.pageToken
        } while (pageToken != null)
        return records
    }

    private fun addExerciseInterval(
        byDate: MutableMap<String, DailyHealth>,
        start: Instant,
        end: Instant,
        zone: ZoneId
    ) {
        if (end <= start) return
        var cursor = start
        while (cursor < end) {
            val localDate = cursor.atZone(zone).toLocalDate()
            val nextDay = localDate.plusDays(1).atStartOfDay(zone).toInstant()
            val intervalEnd = minOf(end, nextDay)
            val key = localDate.format(DateTimeFormatter.ISO_LOCAL_DATE)
            byDate[key]?.exerciseIntervals?.add(cursor to intervalEnd)
            cursor = intervalEnd
        }
    }

    private fun dailyActiveMinutes(day: DailyHealth): Int {
        return (mergedDurationMillis(day.exerciseIntervals) / 60_000).toInt().coerceIn(0, 1440)
    }

    private fun mergedDurationMillis(intervals: List<Pair<Instant, Instant>>): Long {
        val sorted = intervals.sortedBy { it.first }
        var totalMillis = 0L
        var activeStart: Instant? = null
        var activeEnd: Instant? = null
        sorted.forEach { (start, end) ->
            val previousEnd = activeEnd
            if (previousEnd == null || start > previousEnd) {
                val previousStart = activeStart
                if (previousStart != null && previousEnd != null) {
                    totalMillis += Duration.between(previousStart, previousEnd).toMillis()
                }
                activeStart = start
                activeEnd = end
            } else if (end > previousEnd) {
                activeEnd = end
            }
        }
        val finalStart = activeStart
        val finalEnd = activeEnd
        if (finalStart != null && finalEnd != null) {
            totalMillis += Duration.between(finalStart, finalEnd).toMillis()
        }
        return totalMillis.coerceAtLeast(0)
    }

    private fun dailySleepHours(day: DailyHealth): Double =
        (mergedDurationMillis(day.sleepIntervals) / 3_600_000.0)
            .coerceIn(0.0, 24.0)
            .let { (it * 10).roundToInt() / 10.0 }
}
