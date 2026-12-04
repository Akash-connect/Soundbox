const fs = require('fs');
const path = require('path');
const {
  withAndroidManifest,
  withDangerousMod,
  withMainApplication,
} = require('@expo/config-plugins');

function buildVoiceTemplatesKt(packageName) {
  return `package ${packageName}.soundbox

import java.util.Locale
import kotlin.math.floor
import kotlin.math.roundToInt

object VoiceTemplates {
    fun buildAnnouncement(amount: Double, appName: String, langTag: String): String {
        val rounded = (amount * 100.0).roundToInt() / 100.0
        val rupees = floor(rounded).toInt()
        val paise = ((rounded - rupees) * 100.0).roundToInt()
        val hasPaise = paise > 0
        val app = appName.ifBlank { "UPI" }

        val numText = if (!hasPaise) {
            rupees.toString()
        } else if (langTag == "en-IN") {
            "$rupees rupees and $paise paise"
        } else {
            String.format(Locale.US, "%d.%02d", rupees, paise)
        }

        return when (langTag) {
            "hi-IN" -> "$app पर $numText रुपये प्राप्त हुए"
            "mr-IN" -> "$app वर $numText रुपये प्राप्त झाले"
            "ta-IN" -> "$app மூலம் $numText ரூபாய் பெறப்பட்டது"
            "te-IN" -> "$app ద్వారా $numText రూపాయలు వచ్చాయి"
            "kn-IN" -> "$app ಮೂಲಕ $numText ರೂಪಾಯಿ ಸ್ವೀಕರಿಸಲಾಗಿದೆ"
            "bn-IN" -> "$app-তে $numText টাকা পাওয়া গেছে"
            "gu-IN" -> "$app પર $numText રૂપિયા મળ્યા છે"
            else -> {
                val unit = if (hasPaise) numText else "$numText rupees"
                "Received $unit on $app"
            }
        }
    }
}
`;
}

function buildUpiTextParserKt(packageName) {
  return `package ${packageName}.soundbox

import java.util.Locale
import kotlin.math.roundToInt

data class ParsedNativeUpiPayment(
    val amount: Double,
    val payerName: String,
    val payerVpa: String,
    val appName: String,
    val utr: String,
    val rawText: String
)

object UpiTextParser {
    private val creditRegex = Regex(
        """\\b(received|recieved|credited|credit|paid you|sent you|money received|payment received|settled|prapt|upi/cr)\\b""",
        RegexOption.IGNORE_CASE
    )
    private val signalRegex = Regex(
        """(₹|rs\\.?|inr|\\bupi\\b|\\ba/c\\b|\\butr\\b|\\bvpa\\b)""",
        RegexOption.IGNORE_CASE
    )
    private val debitRegex = Regex(
        """\\b(debited|paid to|sent to|you paid|you sent|failed|declined|pending|requested|requesting|collect request|mandate|autopay reminder|otp|one time password)\\b""",
        RegexOption.IGNORE_CASE
    )
    private val amountRegexPrimary = Regex(
        """(?:₹|rs\\.?|inr)\\s*([\\d,]+(?:\\.\\d{1,2})?)""",
        RegexOption.IGNORE_CASE
    )
    private val amountRegexFallback = Regex(
        """(?:received|recieved|credited|credited with|credited by|paid you|sent you)\\s*(?:₹|rs\\.?|inr)?\\s*([\\d,]+(?:\\.\\d{1,2})?)""",
        RegexOption.IGNORE_CASE
    )
    private val vpaRegex = Regex("""\\b([a-zA-Z0-9._-]+@[a-zA-Z]{2,})\\b""")
    private val fromRegex = Regex(
        """\\b(?:from|by)\\s+([A-Za-z][A-Za-z\\s.]{1,35}?)(?=\\s+(?:via|on|using|utr|ref|upi|for|to|at)\\b|[.,!]|$)""",
        RegexOption.IGNORE_CASE
    )
    private val utrRegex = Regex(
        """\\b(?:utr|ref(?:\\s*no)?|txn(?:\\s*id)?|upi\\s*ref|upi/cr)[:.\\s#/-]*([A-Za-z0-9]{8,24})\\b""",
        RegexOption.IGNORE_CASE
    )

    fun inferAppName(packageName: String, text: String): String {
        return when (packageName) {
            "com.phonepe.app.business", "com.phonepe.app" -> "PhonePe"
            "com.google.android.apps.nbu.paisa.user" -> "Google Pay"
            "net.one97.paytm", "com.paytm.business" -> "Paytm"
            "in.org.npci.upiapp" -> "BHIM"
            "in.amazon.mShop.android.shopping", "com.amazon.mShop.android.shopping" -> "Amazon Pay"
            "com.dreamplug.androidapp" -> "CRED"
            "com.whatsapp" -> "WhatsApp Pay"
            "com.naviapp" -> "Navi"
            "money.super.payments" -> "super.money"
            "com.fampay.in" -> "FamPay"
            "com.mobikwik_new" -> "MobiKwik"
            "com.myairtelapp" -> "Airtel Pay"
            "com.jio.myjio" -> "JioPay"
            "com.csam.icici.bank.imobile" -> "ICICI UPI"
            "com.snapwork.hdfc" -> "HDFC UPI"
            "com.sbi.lotusintouch" -> "SBI UPI"
            "com.axis.mobile" -> "Axis UPI"
            "com.msf.kbank.mobile" -> "Kotak UPI"
            "com.google.android.apps.messaging", "com.samsung.android.messaging" -> "Bank SMS"
            else -> {
                val lower = (packageName + " " + text).lowercase(Locale.ROOT)
                when {
                    lower.contains("phonepe") -> "PhonePe"
                    lower.contains("gpay") || lower.contains("google pay") -> "Google Pay"
                    lower.contains("paytm") -> "Paytm"
                    lower.contains("bhim") -> "BHIM"
                    lower.contains("amazon") -> "Amazon Pay"
                    lower.contains("cred") -> "CRED"
                    lower.contains("whatsapp") -> "WhatsApp Pay"
                    lower.contains("navi") -> "Navi"
                    lower.contains("a/c") || lower.contains("acct") -> "Bank SMS"
                    else -> "UPI"
                }
            }
        }
    }

    fun parseCredit(packageName: String, title: String, body: String): ParsedNativeUpiPayment? {
        val rawText = listOf(title.trim(), body.trim()).filter { it.isNotEmpty() }.joinToString(" - ")
        if (rawText.isBlank()) return null
        if (debitRegex.containsMatchIn(rawText) && !creditRegex.containsMatchIn(rawText)) return null
        if (!creditRegex.containsMatchIn(rawText)) return null
        if (!signalRegex.containsMatchIn(rawText)) return null

        val match = amountRegexPrimary.find(rawText) ?: amountRegexFallback.find(rawText) ?: return null
        val cleaned = match.groupValues.getOrNull(1)?.replace(",", "") ?: return null
        val parsed = cleaned.toDoubleOrNull() ?: return null
        if (!parsed.isFinite() || parsed <= 0.0) return null

        val amount = (parsed * 100.0).roundToInt() / 100.0
        val vpa = vpaRegex.find(rawText)?.groupValues?.getOrNull(1) ?: ""
        val payerName = fromRegex.find(rawText)?.groupValues?.getOrNull(1)?.trim()
            ?: if (vpa.isNotEmpty()) vpa.substringBefore("@") else "Customer"
        val utr = utrRegex.find(rawText)?.groupValues?.getOrNull(1)
            ?: ("NTF" + System.currentTimeMillis().toString().takeLast(10))

        return ParsedNativeUpiPayment(
            amount = amount,
            payerName = payerName,
            payerVpa = vpa,
            appName = inferAppName(packageName, rawText),
            utr = utr,
            rawText = rawText
        )
    }
}
`;
}

function buildBootReceiverKt(packageName) {
  return `package ${packageName}.soundbox

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        if (intent?.action != Intent.ACTION_BOOT_COMPLETED) return
        val prefs = context.getSharedPreferences(UpiNotificationModule.PREFS_NAME, Context.MODE_PRIVATE)
        val wasActive = prefs.getBoolean(UpiNotificationModule.KEY_SOUNDBOX_ACTIVE, false)
        if (!wasActive) return

        val businessName = prefs.getString(UpiNotificationModule.KEY_BUSINESS_NAME, "Soundbox Pay") ?: "Soundbox Pay"
        val serviceIntent = Intent(context, SoundboxForegroundService::class.java).apply {
            putExtra(SoundboxForegroundService.EXTRA_BUSINESS_NAME, businessName)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.startForegroundService(serviceIntent)
        } else {
            context.startService(serviceIntent)
        }
    }
}
`;
}

function buildForegroundServiceKt(packageName) {
  return `package ${packageName}.soundbox

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder

class SoundboxForegroundService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            val prefs = getSharedPreferences(UpiNotificationModule.PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit().putBoolean(UpiNotificationModule.KEY_SOUNDBOX_ACTIVE, false).apply()
            UpiNotificationModule.emitForegroundStopped()
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
            return START_NOT_STICKY
        }

        val businessName = intent?.getStringExtra(EXTRA_BUSINESS_NAME) ?: "Soundbox Pay"
        val prefs = getSharedPreferences(UpiNotificationModule.PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .putBoolean(UpiNotificationModule.KEY_SOUNDBOX_ACTIVE, true)
            .putString(UpiNotificationModule.KEY_BUSINESS_NAME, businessName)
            .apply()

        createChannel()
        val notification = buildNotification(businessName)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }

        return START_STICKY
    }

    private fun createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Soundbox Active Listener",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Keeps UPI payment voice alerts active in the background"
                setShowBadge(false)
            }
            manager.createNotificationChannel(channel)
        }
    }

    private fun buildNotification(businessName: String): Notification {
        val launchIntent = packageManager.getLaunchIntentForPackage(packageName)
        val contentIntent = PendingIntent.getActivity(
            this,
            0,
            launchIntent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        val stopIntent = Intent(this, SoundboxForegroundService::class.java).apply {
            action = ACTION_STOP
        }
        val stopPendingIntent = PendingIntent.getService(
            this,
            1,
            stopIntent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            Notification.Builder(this)
        }

        return builder
            .setContentTitle("$businessName • Soundbox Active")
            .setContentText("Listening for incoming UPI QR payments")
            .setSmallIcon(applicationInfo.icon)
            .setContentIntent(contentIntent)
            .setOngoing(true)
            .addAction(
                Notification.Action.Builder(null, "Stop", stopPendingIntent).build()
            )
            .build()
    }

    companion object {
        const val CHANNEL_ID = "soundbox_foreground_service"
        const val NOTIFICATION_ID = 7041
        const val ACTION_STOP = "${packageName}.soundbox.ACTION_STOP"
        const val EXTRA_BUSINESS_NAME = "businessName"
    }
}
`;
}

function buildListenerServiceKt(packageName) {
  return `package ${packageName}.soundbox

import android.app.Notification
import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.os.Build
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.speech.tts.TextToSpeech
import org.json.JSONArray
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale
import java.util.concurrent.Executors

class UpiNotificationListenerService : NotificationListenerService(), TextToSpeech.OnInitListener {
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private val pendingSpeech = mutableListOf<Pair<String, String>>()
    private val networkExecutor = Executors.newSingleThreadExecutor()

    override fun onCreate() {
        super.onCreate()
        tts = TextToSpeech(applicationContext, this)
    }

    override fun onDestroy() {
        networkExecutor.shutdown()
        tts?.stop()
        tts?.shutdown()
        tts = null
        super.onDestroy()
    }

    override fun onInit(status: Int) {
        if (status == TextToSpeech.SUCCESS) {
            ttsReady = true
            synchronized(pendingSpeech) {
                for ((msg, lang) in pendingSpeech) {
                    speakNow(msg, lang)
                }
                pendingSpeech.clear()
            }
        }
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn == null) return
        val pkg = sbn.packageName ?: return
        if (pkg == applicationContext.packageName) return

        val watched = UpiNotificationModule.getWatchedPackages(applicationContext)
        if (watched.isNotEmpty() && !watched.contains(pkg)) return

        val extras = sbn.notification?.extras ?: return
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString() ?: ""
        val body = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()
            ?: extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()
            ?: ""

        if (title.isBlank() && body.isBlank()) return

        if (UpiNotificationModule.hasActiveBridge()) {
            UpiNotificationModule.emitNotification(pkg, title, body)
            return
        }

        // Headless fallback when React Native JS bridge is killed
        val parsed = UpiTextParser.parseCredit(pkg, title, body) ?: return
        if (!markUtrIfNew(parsed.utr)) return

        persistPendingTransaction(parsed)
        ingestToBackendAsync(parsed)
        val langTag = UpiNotificationModule.getSavedLanguage(applicationContext)
        val speech = VoiceTemplates.buildAnnouncement(parsed.amount, parsed.appName, langTag)
        playChimeThenSpeak(speech, langTag)
    }

    private fun ingestToBackendAsync(tx: ParsedNativeUpiPayment) {
        val cfg = UpiNotificationModule.getBackendConfig(applicationContext)
        if (cfg.role != "owner" || cfg.backendUrl.isBlank()) return

        networkExecutor.execute {
            var conn: HttpURLConnection? = null
            try {
                val url = URL(cfg.backendUrl.trimEnd('/') + "/api/transactions/ingest")
                conn = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = 5000
                    readTimeout = 5000
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json")
                    if (cfg.authToken.isNotBlank()) {
                        setRequestProperty("Authorization", "Bearer " + cfg.authToken)
                    }
                }
                val body = JSONObject().apply {
                    put("merchantId", cfg.merchantId.ifBlank { "demo-merchant" })
                    put("amount", tx.amount)
                    put("payerName", tx.payerName)
                    put("payerVpa", tx.payerVpa)
                    put("appName", tx.appName)
                    put("utr", tx.utr)
                    put("rawText", tx.rawText)
                }.toString()

                OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
                    writer.write(body)
                    writer.flush()
                }
                conn.responseCode
            } catch (_: Exception) {
                // Pending transaction remains saved in SharedPreferences for retry when app opens
            } finally {
                conn?.disconnect()
            }
        }
    }

    private fun markUtrIfNew(utr: String): Boolean {
        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val seen = prefs.getStringSet(KEY_SEEN_UTRS, emptySet())?.toMutableSet() ?: mutableSetOf()
        if (seen.contains(utr)) return false
        seen.add(utr)
        if (seen.size > 100) {
            seen.clear()
            seen.add(utr)
        }
        prefs.edit().putStringSet(KEY_SEEN_UTRS, seen).apply()
        return true
    }

    private fun persistPendingTransaction(tx: ParsedNativeUpiPayment) {
        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val existingRaw = prefs.getString(KEY_PENDING_TX, "[]") ?: "[]"
        val arr = try { JSONArray(existingRaw) } catch (_: Exception) { JSONArray() }
        val obj = JSONObject().apply {
            put("amount", tx.amount)
            put("payerName", tx.payerName)
            put("payerVpa", tx.payerVpa)
            put("appName", tx.appName)
            put("utr", tx.utr)
            put("rawText", tx.rawText)
            put("createdAt", System.currentTimeMillis())
        }
        arr.put(obj)
        prefs.edit().putString(KEY_PENDING_TX, arr.toString()).apply()
    }

    private fun playChimeThenSpeak(text: String, langTag: String) {
        try {
            val resId = resources.getIdentifier("soundbox_chime", "raw", packageName)
            if (resId != 0) {
                val mp = MediaPlayer.create(applicationContext, resId)
                if (mp != null) {
                    mp.setOnCompletionListener { player ->
                        player.release()
                        speakOrQueue(text, langTag)
                    }
                    mp.setOnErrorListener { player, _, _ ->
                        player.release()
                        speakOrQueue(text, langTag)
                        true
                    }
                    mp.start()
                    return
                }
            }
        } catch (_: Exception) {
            // Fall through to immediate speech
        }
        speakOrQueue(text, langTag)
    }

    private fun speakOrQueue(text: String, langTag: String) {
        if (!ttsReady) {
            synchronized(pendingSpeech) {
                pendingSpeech.add(text to langTag)
            }
            return
        }
        speakNow(text, langTag)
    }

    private fun speakNow(text: String, langTag: String) {
        val audioManager = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build()
                )
                .build()
            audioManager.requestAudioFocus(req)
        }
        val locale = Locale.forLanguageTag(langTag)
        val avail = tts?.isLanguageAvailable(locale) ?: TextToSpeech.LANG_MISSING_DATA
        tts?.language = if (avail >= TextToSpeech.LANG_AVAILABLE) locale else Locale.forLanguageTag("en-IN")
        tts?.speak(text, TextToSpeech.QUEUE_ADD, null, "tx_" + System.currentTimeMillis())
    }

    companion object {
        const val PREFS_NAME = "soundbox_native_prefs"
        const val KEY_PENDING_TX = "pending_tx_json"
        const val KEY_SEEN_UTRS = "seen_utrs"
    }
}
`;
}

function buildModuleKt(packageName) {
  return `package ${packageName}.soundbox

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.speech.tts.TextToSpeech
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.util.Locale

class UpiNotificationModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    init {
        activeContext = reactContext
    }

    override fun getName(): String = "UpiNotificationListener"

    @ReactMethod
    fun isPermissionGranted(promise: Promise) {
        try {
            val flat = Settings.Secure.getString(
                reactContext.contentResolver,
                "enabled_notification_listeners"
            ) ?: ""
            val expected = ComponentName(
                reactContext,
                UpiNotificationListenerService::class.java
            ).flattenToString()
            promise.resolve(flat.contains(expected) || flat.contains(reactContext.packageName))
        } catch (_: Exception) {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun openNotificationSettings(promise: Promise) {
        try {
            val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            reactContext.startActivity(intent)
            promise.resolve(null)
        } catch (e: Exception) {
            promise.reject("OPEN_SETTINGS_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun setWatchedPackages(packages: ReadableArray, promise: Promise) {
        val next = mutableSetOf<String>()
        for (i in 0 until packages.size()) {
            packages.getString(i)?.let { next.add(it) }
        }
        val prefs = reactContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit().putStringSet(KEY_WATCHED_PACKAGES, next).apply()
        promise.resolve(null)
    }

    @ReactMethod
    fun setVoiceLanguage(languageTag: String, promise: Promise) {
        val prefs = reactContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit().putString(KEY_VOICE_LANG, languageTag).apply()
        promise.resolve(null)
    }

    @ReactMethod
    fun setBackendConfig(
        backendUrl: String,
        merchantId: String,
        authToken: String,
        deviceRole: String,
        promise: Promise
    ) {
        val prefs = reactContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .putString(KEY_BACKEND_URL, backendUrl)
            .putString(KEY_MERCHANT_ID, merchantId)
            .putString(KEY_AUTH_TOKEN, authToken)
            .putString(KEY_DEVICE_ROLE, deviceRole)
            .apply()
        promise.resolve(null)
    }

    @ReactMethod
    fun isTtsLanguageAvailable(languageTag: String, promise: Promise) {
        var checkTts: TextToSpeech? = null
        checkTts = TextToSpeech(reactContext) { status ->
            try {
                if (status != TextToSpeech.SUCCESS) {
                    promise.resolve(false)
                } else {
                    val code = checkTts?.isLanguageAvailable(Locale.forLanguageTag(languageTag))
                        ?: TextToSpeech.LANG_MISSING_DATA
                    promise.resolve(code >= TextToSpeech.LANG_AVAILABLE)
                }
            } catch (_: Exception) {
                promise.resolve(false)
            } finally {
                checkTts?.shutdown()
            }
        }
    }

    @ReactMethod
    fun openTtsInstallSettings(promise: Promise) {
        try {
            val intent = Intent(TextToSpeech.Engine.ACTION_INSTALL_TTS_DATA).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            reactContext.startActivity(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("TTS_INSTALL_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun startForegroundService(businessName: String, promise: Promise) {
        try {
            val intent = Intent(reactContext, SoundboxForegroundService::class.java).apply {
                putExtra(SoundboxForegroundService.EXTRA_BUSINESS_NAME, businessName)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                reactContext.startForegroundService(intent)
            } else {
                reactContext.startService(intent)
            }
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("FOREGROUND_SERVICE_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun stopForegroundService(promise: Promise) {
        try {
            val prefs = reactContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit().putBoolean(KEY_SOUNDBOX_ACTIVE, false).apply()
            val intent = Intent(reactContext, SoundboxForegroundService::class.java)
            reactContext.stopService(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("STOP_SERVICE_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun isBatteryOptimizationIgnored(promise: Promise) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
            promise.resolve(true)
            return
        }
        val pm = reactContext.getSystemService(Context.POWER_SERVICE) as PowerManager
        promise.resolve(pm.isIgnoringBatteryOptimizations(reactContext.packageName))
    }

    @ReactMethod
    fun requestIgnoreBatteryOptimization(promise: Promise) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                    data = Uri.parse("package:" + reactContext.packageName)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                reactContext.startActivity(intent)
            }
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("BATTERY_OPT_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun getMediaVolumePercent(promise: Promise) {
        try {
            val audio = reactContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            val current = audio.getStreamVolume(AudioManager.STREAM_MUSIC)
            val max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
            promise.resolve((current * 100) / max)
        } catch (_: Exception) {
            promise.resolve(100)
        }
    }

    @ReactMethod
    fun drainPendingNativeTransactions(promise: Promise) {
        val prefs = reactContext.getSharedPreferences(
            UpiNotificationListenerService.PREFS_NAME,
            Context.MODE_PRIVATE
        )
        val raw = prefs.getString(UpiNotificationListenerService.KEY_PENDING_TX, "[]") ?: "[]"
        prefs.edit().remove(UpiNotificationListenerService.KEY_PENDING_TX).apply()
        promise.resolve(raw)
    }

    @ReactMethod
    fun addListener(eventName: String) {
        // Required for RN NativeEventEmitter
    }

    @ReactMethod
    fun removeListeners(count: Int) {
        // Required for RN NativeEventEmitter
    }

    companion object {
        const val PREFS_NAME = "soundbox_module_prefs"
        const val KEY_WATCHED_PACKAGES = "watched_packages"
        const val KEY_VOICE_LANG = "voice_language"
        const val KEY_SOUNDBOX_ACTIVE = "soundbox_active"
        const val KEY_BUSINESS_NAME = "business_name"
        const val KEY_BACKEND_URL = "backend_url"
        const val KEY_MERCHANT_ID = "merchant_id"
        const val KEY_AUTH_TOKEN = "auth_token"
        const val KEY_DEVICE_ROLE = "device_role"

        data class NativeBackendConfig(
            val backendUrl: String,
            val merchantId: String,
            val authToken: String,
            val role: String
        )

        fun getBackendConfig(context: Context): NativeBackendConfig {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            return NativeBackendConfig(
                backendUrl = prefs.getString(KEY_BACKEND_URL, "") ?: "",
                merchantId = prefs.getString(KEY_MERCHANT_ID, "demo-merchant") ?: "demo-merchant",
                authToken = prefs.getString(KEY_AUTH_TOKEN, "") ?: "",
                role = prefs.getString(KEY_DEVICE_ROLE, "owner") ?: "owner"
            )
        }

        @Volatile
        private var activeContext: ReactApplicationContext? = null

        fun hasActiveBridge(): Boolean {
            val ctx = activeContext ?: return false
            return ctx.hasActiveReactInstance()
        }

        fun getWatchedPackages(context: Context): Set<String> {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            return prefs.getStringSet(KEY_WATCHED_PACKAGES, emptySet()) ?: emptySet()
        }

        fun getSavedLanguage(context: Context): String {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            return prefs.getString(KEY_VOICE_LANG, "en-IN") ?: "en-IN"
        }

        fun emitNotification(packageName: String, title: String, body: String) {
            val ctx = activeContext ?: return
            if (!ctx.hasActiveReactInstance()) return

            val payload = Arguments.createMap().apply {
                putString("packageName", packageName)
                putString("title", title)
                putString("body", body)
            }

            ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                .emit("onUpiNotificationPosted", payload)
        }

        fun emitForegroundStopped() {
            val ctx = activeContext ?: return
            if (!ctx.hasActiveReactInstance()) return
            ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                .emit("onSoundboxForegroundStopped", Arguments.createMap())
        }
    }
}
`;
}

function buildPackageKt(packageName) {
  return `package ${packageName}.soundbox

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class UpiNotificationPackage : ReactPackage {
    override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> {
        return listOf(UpiNotificationModule(reactContext))
    }

    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> {
        return emptyList()
    }
}
`;
}

module.exports = function withUpiNotificationListener(config) {
  const androidPackage = config.android?.package || 'com.soundboxpay.app';

  // 1. Add Services, BootReceiver & permissions to AndroidManifest.xml
  config = withAndroidManifest(config, (mod) => {
    const manifest = mod.modResults.manifest;
    manifest['uses-permission'] = manifest['uses-permission'] || [];
    const requiredPerms = [
      'android.permission.POST_NOTIFICATIONS',
      'android.permission.FOREGROUND_SERVICE',
      'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
      'android.permission.WAKE_LOCK',
      'android.permission.RECEIVE_BOOT_COMPLETED',
      'android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS',
    ];
    for (const perm of requiredPerms) {
      if (!manifest['uses-permission'].some((p) => p.$?.['android:name'] === perm)) {
        manifest['uses-permission'].push({ $: { 'android:name': perm } });
      }
    }

    const app = manifest.application?.[0];
    if (app) {
      app.service = app.service || [];
      app.receiver = app.receiver || [];

      const listenerServiceName = `${androidPackage}.soundbox.UpiNotificationListenerService`;
      if (!app.service.some((s) => s.$?.['android:name'] === listenerServiceName)) {
        app.service.push({
          $: {
            'android:name': listenerServiceName,
            'android:label': 'Soundbox UPI Listener',
            'android:permission': 'android.permission.BIND_NOTIFICATION_LISTENER_SERVICE',
            'android:exported': 'true',
          },
          'intent-filter': [
            {
              action: [
                {
                  $: {
                    'android:name':
                      'android.service.notification.NotificationListenerService',
                  },
                },
              ],
            },
          ],
        });
      }

      const fgServiceName = `${androidPackage}.soundbox.SoundboxForegroundService`;
      if (!app.service.some((s) => s.$?.['android:name'] === fgServiceName)) {
        app.service.push({
          $: {
            'android:name': fgServiceName,
            'android:exported': 'false',
            'android:foregroundServiceType': 'mediaPlayback',
          },
        });
      }

      const bootReceiverName = `${androidPackage}.soundbox.BootReceiver`;
      if (!app.receiver.some((r) => r.$?.['android:name'] === bootReceiverName)) {
        app.receiver.push({
          $: {
            'android:name': bootReceiverName,
            'android:enabled': 'true',
            'android:exported': 'true',
          },
          'intent-filter': [
            {
              action: [
                {
                  $: {
                    'android:name': 'android.intent.action.BOOT_COMPLETED',
                  },
                },
              ],
            },
          ],
        });
      }
    }
    return mod;
  });

  // 2. Write Kotlin native files + copy res/raw/soundbox_chime.wav
  config = withDangerousMod(config, [
    'android',
    async (mod) => {
      const pkgPath = androidPackage.replace(/\./g, path.sep);
      const targetDir = path.join(
        mod.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'java',
        pkgPath,
        'soundbox'
      );
      fs.mkdirSync(targetDir, { recursive: true });
      fs.writeFileSync(
        path.join(targetDir, 'VoiceTemplates.kt'),
        buildVoiceTemplatesKt(androidPackage),
        'utf8'
      );
      fs.writeFileSync(
        path.join(targetDir, 'UpiTextParser.kt'),
        buildUpiTextParserKt(androidPackage),
        'utf8'
      );
      fs.writeFileSync(
        path.join(targetDir, 'BootReceiver.kt'),
        buildBootReceiverKt(androidPackage),
        'utf8'
      );
      fs.writeFileSync(
        path.join(targetDir, 'SoundboxForegroundService.kt'),
        buildForegroundServiceKt(androidPackage),
        'utf8'
      );
      fs.writeFileSync(
        path.join(targetDir, 'UpiNotificationListenerService.kt'),
        buildListenerServiceKt(androidPackage),
        'utf8'
      );
      fs.writeFileSync(
        path.join(targetDir, 'UpiNotificationModule.kt'),
        buildModuleKt(androidPackage),
        'utf8'
      );
      fs.writeFileSync(
        path.join(targetDir, 'UpiNotificationPackage.kt'),
        buildPackageKt(androidPackage),
        'utf8'
      );

      const chimeSrc = path.join(mod.modRequest.projectRoot, 'assets', 'sounds', 'chime.wav');
      if (fs.existsSync(chimeSrc)) {
        const rawDir = path.join(
          mod.modRequest.platformProjectRoot,
          'app',
          'src',
          'main',
          'res',
          'raw'
        );
        fs.mkdirSync(rawDir, { recursive: true });
        fs.copyFileSync(chimeSrc, path.join(rawDir, 'soundbox_chime.wav'));
      }
      return mod;
    },
  ]);

  // 3. Register UpiNotificationPackage in MainApplication.kt
  config = withMainApplication(config, (mod) => {
    let contents = mod.modResults.contents;
    const importLine = `import ${androidPackage}.soundbox.UpiNotificationPackage`;
    if (!contents.includes(importLine)) {
      contents = contents.replace(
        /^package\s+[^\n]+\n/,
        (match) => `${match}${importLine}\n`
      );
    }
    if (!contents.includes('UpiNotificationPackage()')) {
      contents = contents.replace(
        /PackageList\(this\)\.packages\.apply\s*\{/,
        (match) => `${match}\n              add(UpiNotificationPackage())`
      );
    }
    mod.modResults.contents = contents;
    return mod;
  });

  return config;
};
