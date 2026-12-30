const fs = require('fs');
const path = require('path');
const {
    withAndroidManifest,
    withAppBuildGradle,
    withDangerousMod,
    withMainApplication,
} = require('@expo/config-plugins');

function escapeKotlinPackage(pkg) {
    return pkg
        .split('.')
        .map((seg) => (['in', 'is', 'as', 'object'].includes(seg) ? `\`${seg}\`` : seg))
        .join('.');
}

function buildVoiceTemplatesKt(packageName) {
    return `package ${escapeKotlinPackage(packageName)}.soundbox

import java.util.Locale
import kotlin.math.floor
import kotlin.math.roundToInt

object VoiceTemplates {
    private val PLACEHOLDER_PAYERS = setOf(
        "customer",
        "upi customer",
        "upi user",
        "unknown",
        "someone",
        "payer",
        "sender",
        "n/a",
        "na"
    )

    fun resolveTtsLocaleTag(langTag: String): String {
        val clean = langTag.trim()
        return clean.ifEmpty { "en-IN" }
    }

    fun formatSpokenPayerName(raw: String): String? {
        val clean = raw.trim().replace(Regex("""\\s+"""), " ")
        if (clean.isEmpty()) return null
        if (PLACEHOLDER_PAYERS.contains(clean.lowercase(Locale.ROOT))) return null
        val isAllCapsLatin = Regex("""^[A-Z0-9\\s.'-]+$""").matches(clean) &&
            Regex("""[A-Z]{2,}""").containsMatchIn(clean)
        if (isAllCapsLatin) {
            return clean.lowercase(Locale.ROOT)
                .split(" ")
                .filter { it.isNotEmpty() }
                .joinToString(" ") { w ->
                    w.replaceFirstChar { ch -> ch.titlecase(Locale.ROOT) }
                }
        }
        return clean
    }

    fun buildAnnouncement(
        amount: Double,
        appName: String,
        langTag: String,
        payerName: String = "",
        announceAppName: Boolean = true,
        announcePayerName: Boolean = false
    ): String {
        val rounded = (amount * 100.0).roundToInt() / 100.0
        val rupees = floor(rounded).toInt()
        val paise = ((rounded - rupees) * 100.0).roundToInt()
        val hasPaise = paise > 0
        val app = if (announceAppName && appName.isNotBlank()) appName else "UPI"
        val spokenPayer = if (announcePayerName) formatSpokenPayerName(payerName) else null

        val numText = if (!hasPaise) {
            rupees.toString()
        } else if (langTag == "en-IN") {
            "$rupees rupees and $paise paise"
        } else {
            String.format(Locale.US, "%d.%02d", rupees, paise)
        }

        return when (langTag) {
            "hi-IN" -> {
                val appPart = if (announceAppName) "$app पर " else ""
                val payerPart = if (spokenPayer != null) ", $spokenPayer से" else ""
                "\${appPart}$numText रुपये प्राप्त हुए$payerPart"
            }
            "mr-IN" -> {
                val appPart = if (announceAppName) "$app वर " else ""
                val payerPart = if (spokenPayer != null) ", $spokenPayer कडून" else ""
                "\${appPart}$numText रुपये प्राप्त झाले$payerPart"
            }
            "ta-IN" -> {
                val appPart = if (announceAppName) "$app மூலம் " else ""
                val payerPart = if (spokenPayer != null) ", அனுப்பியவர் $spokenPayer" else ""
                "\${appPart}$numText ரூபாய் பெறப்பட்டது$payerPart"
            }
            "te-IN" -> {
                val appPart = if (announceAppName) "$app ద్వారా " else ""
                val payerPart = if (spokenPayer != null) ", పంపినవారు $spokenPayer" else ""
                "\${appPart}$numText రూపాయలు వచ్చాయి$payerPart"
            }
            "kn-IN" -> {
                val appPart = if (announceAppName) "$app ಮೂಲಕ " else ""
                val payerPart = if (spokenPayer != null) ", ಕಳುಹಿಸಿದವರು $spokenPayer" else ""
                "\${appPart}$numText ರೂಪಾಯಿ ಸ್ವೀಕರಿಸಲಾಗಿದೆ$payerPart"
            }
            "bn-IN" -> {
                val appPart = if (announceAppName) "$app-তে " else ""
                val payerPart = if (spokenPayer != null) ", $spokenPayer থেকে" else ""
                "\${appPart}$numText টাকা পাওয়া গেছে$payerPart"
            }
            "gu-IN" -> {
                val appPart = if (announceAppName) "$app પર " else ""
                val payerPart = if (spokenPayer != null) ", $spokenPayer તરફથી" else ""
                "\${appPart}$numText રૂપિયા મળ્યા છે$payerPart"
            }
            "ml-IN" -> {
                val appPart = if (announceAppName) "$app വഴി " else ""
                val payerPart = if (spokenPayer != null) ", അയച്ചത് $spokenPayer" else ""
                "\${appPart}$numText രൂപ ലഭിച്ചു$payerPart"
            }
            "pa-IN" -> {
                val appPart = if (announceAppName) "$app ਰਾਹੀਂ " else ""
                val payerPart = if (spokenPayer != null) ", $spokenPayer ਵੱਲੋਂ" else ""
                "\${appPart}$numText ਰੁਪਏ ਪ੍ਰਾਪਤ ਹੋਏ$payerPart"
            }
            "or-IN" -> {
                val appPart = if (announceAppName) "$app ଦ୍ୱାରା " else ""
                val payerPart = if (spokenPayer != null) ", $spokenPayer ଙ୍କ ଠାରୁ" else ""
                "\${appPart}$numText ଟଙ୍କା ମିଳିଛି$payerPart"
            }
            else -> {
                val unit = if (hasPaise) numText else "$numText rupees"
                val appPart = if (announceAppName) " on $app" else ""
                val payerPart = if (spokenPayer != null) " from $spokenPayer" else ""
                "Received $unit$appPart$payerPart"
            }
        }
    }
}
`;
}

function buildUpiTextParserKt(packageName) {
    return `package ${escapeKotlinPackage(packageName)}.soundbox

import java.util.Locale
import kotlin.math.roundToInt

data class ParsedNativeUpiPayment(
    val amount: Double,
    val payerName: String,
    val payerVpa: String,
    val appName: String,
    val utr: String,
    val hasExplicitUtr: Boolean,
    val rawText: String
)

data class NativeParseOutcome(
    val payment: ParsedNativeUpiPayment? = null,
    val rejectionReason: String? = null,
    val isSensitiveRedacted: Boolean = false
)

object UpiTextParser {
    private val KNOWN_UPI_PACKAGES = setOf(
        "com.phonepe.app.business",
        "com.phonepe.app",
        "com.google.android.apps.nbu.paisa.user",
        "com.google.android.apps.nbu.paisa.merchant",
        "net.one97.paytm",
        "com.paytm.business",
        "in.org.npci.upiapp",
        "in.amazon.mShop.android.shopping",
        "com.amazon.mShop.android.shopping",
        "com.dreamplug.androidapp",
        "com.bharatpe.app",
        "com.bharatpe.merchant",
        "com.postpe.app",
        "com.naviapp",
        "money.super.payments",
        "com.fampay.in",
        "com.mobikwik_new",
        "com.myairtelapp",
        "com.jio.myjio",
        "com.freecharge.android"
    )

    private val redactedRegex = Regex(
        """(sensitive\\s+notification\\s+content\\s+hidden|contents?\\s+hidden|hidden\\s+for\\s+your\\s+security)""",
        RegexOption.IGNORE_CASE
    )

    private val promoSmsHeaderRegex = Regex(
        """^(?:[A-Z]{2}-)?[A-Z0-9]{2,12}-P$""",
        RegexOption.IGNORE_CASE
    )
    private val personalMobileTitleRegex = Regex("""^(?:\\+?91|0)?[6-9]\\d{9}$""")
    private val nonBankSmsContextRegex = Regex(
        """\\b(?:credited|deposited|added|loaded)\\s+(?:to|in|into|on)\\s+(?:your\\s+)?(?:[A-Za-z0-9&.\\s]{0,20}?)(?:wallet|paytm\\s+wallet|amazon\\s+pay(?:\\s+balance)?|fastag|gift(?:\\s+balance|\\s+card)?|bonus|reward|points?|coins?|game|dream11|rummy|my11circle|loan|credit\\s+limit|demat|trading)\\b|\\b(?:recharge|prepaid|postpaid|broadband|dth|data\\s+pack|electricity(?:\\s+bill)?|water\\s+bill|gas\\s+bill|policy\\s+premium|challan|ticket|pnr|parcel|courier|package)\\b.{0,45}\\b(?:received|successful|credited|done|confirmed|processed)\\b|\\b(?:received|credited|confirmed)\\b.{0,35}\\b(?:recharge|dth|postpaid|broadband|policy|premium|order|shipment|booking|complaint|ticket|parcel)\\b|\\b(?:min(?:imum)?\\s+(?:avg\\.?\\s*)?bal(?:ance)?|amb\\s+requirement|mab\\s+requirement|cheque\\s+(?:no\\.?|stopped|bounced|returned)|kyc\\s+(?:pending|update|required|request|verified)|passbook|e-?statement|account\\s+statement)\\b""",
        RegexOption.IGNORE_CASE
    )
    private val bankSmsAccountRefRegex = Regex(
        """\\b(?:a/?c|acct?|account)\\b(?:\\s*(?:no\\.?|number|num|ending(?:\\s+with)?|#))?[\\s:.-]*(?:(?:[x*]{1,}[-\\s]*\\d{2,8})|(?:\\d{2,8}[x*]{1,})|(?:\\d{4,8}))\\b|\\b(?:a/?c|acct?|account)\\b(?:\\s*(?:no\\.?|#))?[\\s:.-]*[x*]{2,}[x*\\d-]{2,}\\b|\\b(?:hdfc|icici|sbi|state\\s+bank|axis|kotak|kmb|pnb|punjab\\s+national|bob|bank\\s+of\\s+baroda|canara|union\\s+bank|idfc|indusind|yes\\s+bank|federal|rbl|ippb|airtel\\s+payments\\s+bank|paytm\\s+payments\\s+bank|fino|indian\\s+bank|central\\s+bank|bandhan|karur|karnataka|south\\s+indian|au\\s+bank|j&k\\s+bank|bank)\\b[^.\\n]{0,40}\\b(?:a/?c|acct?|account|savings|current)\\b|\\b(?:your|ur)\\s+(?:savings|current|bank)\\s+(?:a/?c|acct?|account)\\b""",
        RegexOption.IGNORE_CASE
    )
    private val bankSmsCreditRegex = Regex(
        """\\b(?:credited|cr\\.?\\s+by|cr\\.?\\s+to|has\\s+(?:a\\s+)?credit|credit\\s+(?:of|by|alert)|upi/cr/)\\b|\\bdeposited\\s+(?:to|in|into)\\s+(?:your\\s+)?(?:[A-Za-z0-9&.\\s]{0,30})?(?:bank|a/?c|acct?)\\b|\\b(?:received|recieved)\\s+(?:₹|rs\\.?|inr\\.?)\\s*[\\d,]+(?:\\.\\d{1,2})?\\s+(?:in|to|into)\\s+(?:your\\s+)?(?:[A-Za-z0-9&.\\s]{0,25})?(?:bank|a/?c|acct?)\\b|(?:जमा|प्राप्त\\s+हुए)""",
        RegexOption.IGNORE_CASE
    )
    private val balanceSectionSplitRegex = Regex(
        """\\b(?:avl\\.?\\s*bal(?:ance)?|available\\s+bal(?:ance)?|closing\\s+bal(?:ance)?|ledger\\s+bal(?:ance)?|clear\\s+bal(?:ance)?|net\\s+bal(?:ance)?|total\\s+bal(?:ance)?|upd\\.?\\s*bal(?:ance)?)\\b""",
        RegexOption.IGNORE_CASE
    )

    private val promoOfferOrSpamRegex = Regex(
        """\\b(offer|offers|promo|promos|promotional|discount|discounts|flat\\s+\\d+%|flat\\s+(?:₹|rs\\.?|inr\\.?)|up\\s*to\\s+(?:₹|rs\\.?|inr\\.?)|upto\\s+(?:₹|rs\\.?|inr\\.?)|save\\s+(?:up\\s*to\\s+|flat\\s+|extra\\s+)?(?:₹|rs\\.?|inr\\.?|\\d+%)|worth\\s+(?:up\\s*to\\s+)?(?:₹|rs\\.?|inr\\.?)|(?:\\d+%|(?:₹|rs\\.?|inr\\.?)\\s*[\\d,]+(?:\\.\\d{1,2})?)\\s+off|off\\s+on\\b|flat\\s+off|instant\\s+off|coupon|coupons|voucher|vouchers|gift\\s*card|e-?gift|promo\\s*code|coupon\\s*code|deal\\s+of|deals|flash\\s+sale|mega\\s+sale|festive\\s+sale|bonanza|jackpot|bumper|lucky\\s+draw|giveaway|limited\\s+(?:time|period|offer)|hurry|ending\\s+soon|expires?\\s+(?:today|soon|on|in)|last\\s+chance|exclusive\\s+offer|special\\s+offer|t\\s*&\\s*c|t&c|terms\\s*(?:and|&)\\s*conditions?\\s+apply|cashback|cash\\s+back|scratch\\s*card|scratch\\s*(?:and|&)\\s*win|reward|rewards|rewarded|bonus|supercoins?|cred\\s+coins?|(?:reward|loyalty|paytm|cred|super|bonus)\\s+(?:points|coins)|spin\\s*(?:and|&|the)\\s*(?:win|wheel)|win\\s+(?:up\\s*to\\s+|upto\\s+)?(?:₹|rs\\.?|inr\\.?|cashback|reward|rewards|prize|prizes|gold|voucher)|won\\s+(?:₹|rs\\.?|inr\\.?|a\\s+(?:scratch|cashback|reward|prize|voucher|gift|coupon))|unlock(?:ed)?\\s+(?:a\\s+|your\\s+)?(?:₹|rs\\.?|reward|scratch|cashback|offer|voucher|deal)|claim\\s+(?:now|your|this|₹|rs\\.?|reward|cashback|bonus|voucher|prize)|redeem|congratulations|congrats|refer\\s*(?:and|&)?\\s*earn|referral|invite\\s+(?:friends|your\\s+friends)|earn\\s+(?:up\\s*to\\s+|upto\\s+|flat\\s+|extra\\s+)?(?:₹|rs\\.?|inr\\.?|\\d+%|cashback|reward|rewards|coins|points)|get\\s+(?:flat|instant|up\\s*to|upto|guaranteed|extra|free|your)?\\s*(?:₹|rs\\.?|inr\\.?|\\d+%)|get\\s+(?:flat|instant|free|extra)?\\s*(?:cashback|reward|rewards|loan|discount|voucher|vouchers|coupon|coins)|assured\\s+(?:₹|rs\\.?|cashback|reward|gift)|free\\s+(?:voucher|coupon|gift|reward|cashback|delivery|soundbox|subscription|plan|pack|recharge|gold|loan)|pre-?approved|pre\\s+approved|(?:personal|business|instant|home|gold|car|bike|education)\\s+loan|loan\\s+(?:of|up\\s*to|upto|offer|offers|approved|sanctioned|disbursed|credited|eligibility|amount|emi)|loans|credit\\s+limit|credit\\s+line|credit\\s+score|cibil|pay\\s+later|postpaid|no-?cost\\s+emi|emi\\s+(?:starts|starting|plan|offer)|apply\\s+now|zero\\s+(?:processing\\s+)?fee|processing\\s+fee|interest\\s+rate|per\\s+annum|p\\.a\\.|mutual\\s+fund|sip\\s+(?:plan|installment|investment|amount|due|started|starting)|invest\\s+(?:in\\s+)?(?:mutual\\s+fund|sip|digital\\s+gold|stocks)|digital\\s+gold|24k\\s+gold|insurance|term\\s+plan|health\\s+cover|policy\\s+premium|demat|ipo\\b|fixed\\s+deposit|complete\\s+(?:your\\s+)?kyc|kyc\\s+(?:pending|update|required)|soundbox\\s+(?:plan|rental|offer)|subscription\\s+(?:plan|pack|renewal)|add\\s+to\\s+cart|added\\s+to\\s+(?:your\\s+)?cart|wishlist|price\\s+drop|back\\s+in\\s+stock|order\\s+(?:placed|confirmed|shipped|dispatched|delivered|received)|out\\s+for\\s+delivery|shipment|tracking\\s+id|booking\\s+confirmed|bill\\s+received|invoice\\s+received|recharge\\s+(?:now|pack|plan|offer|with)|(?:mobile|dth|fastag)\\s+recharge\\s+offer|validity|unlimited\\s+calls|dream11|rummy|fantasy|poker|casino|betting|tournament|contest|prize\\s+pool|daily\\s+summary|weekly\\s+summary|monthly\\s+summary|today'?s\\s+(?:collection|total|sales|earnings|summary)|yesterday'?s\\s+(?:collection|total|sales|summary)|total\\s+(?:collection|sales|earnings)\\s+(?:for|today)|eod\\s+report|business\\s+report|shop\\s+now|buy\\s+now|order\\s+now|book\\s+now|grab\\s+now|avail\\s+now|play\\s+now|join\\s+now|know\\s+more|tap\\s+here|click\\s+here|install\\s+now|download\\s+(?:now|the\\s+app)|subscribe\\s+now|upgrade\\s+now|activate\\s+now|(?:i|we|they)\\s+(?:have\\s+|had\\s+|just\\s+|already\\s+)?received|(?:did\\s+you|have\\s+you)\\s+receive|please\\s+(?:send|pay|transfer))\\b|(?:₹|rs\\.?|inr\\.?)\\s*[\\d,]+(?:\\.\\d{1,2})?\\s*(?:-|–|to)\\s*(?:₹|rs\\.?|inr\\.?)\\s*[\\d,]+(?:\\.\\d{1,2})?|https?://|www\\.|\\b(?:bit\\.ly|goo\\.gl|tinyurl\\.com|amzn\\.to|fkrt\\.it)/|(?:कैशबैक|ऑफर|इनाम|पुरस्कार|स्क्रैच\\s+कार्ड|लोन|बोनस|वाउचर|छूट|जीते|जीतें|क्लेम\\s+करें|रिचार्ज\\s+ऑफर)""",
        RegexOption.IGNORE_CASE
    )

    private val creditRegex = Regex(
        """\\b(received|recieved|credited|paid\\s+you|sent\\s+you|paid\\s+by|money\\s+received|payment\\s+received|new\\s+payment|prapt|upi/cr|cr\\s+alert|you\\s+got|credit\\s+alert)\\b|\\bdeposited\\s+(?:to|in|into)\\s+(?:your\\s+)?(?:[A-Za-z0-9&.\\s]{0,30}?)?(?:bank|a/?c|acct?|account)\\b|\\b(?:sent|paid)\\s+(?:₹|rs\\.?|inr\\.?)?\\s*[\\d,]+(?:\\.\\d{1,2})?\\s+to\\s+(?:you|your\\s+(?:bank|account|a/?c|wallet|upi))\\b|\\bpayment\\s+(?:of\\s+)?(?:₹|rs\\.?|inr\\.?)\\s*[\\d,]+(?:\\.\\d{1,2})?\\s+(?:from|by)\\b|\\bgot\\s+(?:₹|rs\\.?|inr\\.?)\\s*[\\d,]+(?:\\.\\d{1,2})?|(?:प्राप्त|जमा|मिले|मिळाले)""",
        RegexOption.IGNORE_CASE
    )
    private val signalRegex = Regex(
        """(₹|rs\\.?|inr\\.?|\\bupi\\b|\\ba/?c\\b|\\bacct?\\b|\\baccount\\b|\\butr\\b|\\bvpa\\b|\\bimps\\b|\\bneft\\b|रुपये)""",
        RegexOption.IGNORE_CASE
    )
    private val debitRegex = Regex(
        """\\b(debited|withdrawn|deducted|spent|paid\\s+to|sent\\s+to|you\\s+paid|you\\s+sent|you\\s+transferred|transfer(?:red)?\\s+to|money\\s+sent|payment\\s+sent|sent\\s+successfully|paid\\s+successfully|payment\\s+made|purchase\\s+of|spent\\s+(?:at|on)|auto-?debited|bill\\s+paid|failed|declined|unsuccessful|rejected|cancelled|canceled|timed\\s*out|expired|reversed|reversal|will\\s+be\\s+credited|to\\s+be\\s+credited|credit\\s+pending|pending|in\\s+progress|on\\s+hold|awaiting|requested|requesting|collect\\s+request|payment\\s+request|pay\\s+request|money\\s+request|request\\s+(?:of|for|from|received)|approve\\s+(?:to\\s+)?pay|approve\\s+(?:the\\s+)?(?:payment|request)|decline\\s+request|enter\\s+(?:your\\s+)?upi\\s+pin|tap\\s+to\\s+pay|click\\s+(?:here\\s+)?to\\s+pay|pay\\s+now|bill\\s+(?:due|alert|reminder|payment)|payment\\s+(?:due|reminder)|emi\\s+(?:due|reminder|bounce)|overdue|outstanding\\s+(?:due|amount)|min(?:imum)?\\s+amt\\s+due|total\\s+amt\\s+due|statement\\s+(?:is\\s+)?generated|mandate|autopay|auto-?pay|upi\\s+lite\\s+top-?up|wallet\\s+load|added\\s+to\\s+(?:your\\s+)?(?:wallet|upi\\s+lite)|otp|one\\s+time\\s+password|verification\\s+code|do\\s+not\\s+share|mpin|upi\\s+pin|refunded\\s+to\\s+customer|settlement\\s+initiated|settled\\s+to\\s+(?:your\\s+)?bank|bank\\s+settlement|payout\\s+initiated|credit\\s+card)\\b|\\b(?:paid|sent|transferred)\\s+(?:₹|rs\\.?|inr\\.?)?\\s*[\\d,]+(?:\\.\\d{1,2})?\\s+to\\s+(?!you\\b|your\\s+(?:bank|account|a/?c|wallet|upi)\\b)|\\b(?:send|pay)\\s+(?:₹|rs\\.?|inr\\.?)\\s*[\\d,]+(?:\\.\\d{1,2})?\\s+(?:via|using|on|and)\\b|(?:डेबिट|काटे\\s+गए|कट\\s+गए|भेजे\\s+गए|भुगतान\\s+किया|अनुरोध|रिक्वेस्ट|विफल|असफल|अस्वीकृत|ओटीपी)""",
        RegexOption.IGNORE_CASE
    )
    private val knownUpiPaidShortRegex = Regex(
        """\\b(?!you\\b|we\\b|i\\b|they\\b|bill\\b|emi\\b|order\\b|fee\\b|tax\\b|rent\\b|amount\\b|amt\\b|already\\b|just\\b|also\\b|now\\b|pay\\b|get\\b)[A-Za-z\\u0900-\\u0DFF][A-Za-z\\u0900-\\u0DFF.'-]{1,25}(?:\\s+[A-Za-z\\u0900-\\u0DFF][A-Za-z\\u0900-\\u0DFF.'-]{1,25}){0,3}\\s+(?:has\\s+)?paid\\s+(?:₹|rs\\.?|inr\\.?)\\s*[\\d,]+(?:\\.\\d{1,2})?""",
        RegexOption.IGNORE_CASE
    )
    private val knownUpiFromShortRegex = Regex(
        """^(?:(?:phonepe(?:\\s+for)?\\s+business|phonepe|google\\s+pay(?:\\s+for\\s+business)?|gpay|paytm(?:\\s+for)?\\s+business|paytm|bhim|bharatpe|amazon\\s+pay|cred|whatsapp\\s+pay)\\s*[-:|–•]\\s*)?(?:(?:₹|rs\\.?|inr\\.?)\\s*[\\d,]+(?:\\.\\d{1,2})?\\s*[-:|–•\\s]+(?:from|by)\\s+[A-Za-z\\u0900-\\u0DFF][A-Za-z\\u0900-\\u0DFF\\s.'&-]{1,40}|(?:from|by)\\s+[A-Za-z\\u0900-\\u0DFF][A-Za-z\\u0900-\\u0DFF\\s.'&-]{1,40}\\s*[-:|–•\\s]+(?:₹|rs\\.?|inr\\.?)\\s*[\\d,]+(?:\\.\\d{1,2})?)(?:\\s*[|•].*)?$""",
        RegexOption.IGNORE_CASE
    )
    private val amountRegexPrimary = Regex(
        """(?:₹|rs\\.?|inr\\.?)\\s*([\\d,]+(?:\\.\\d{1,2})?)(?!\\s*[-/]\\d)""",
        RegexOption.IGNORE_CASE
    )
    private val amountRegexCreditFallback = Regex(
        """(?:credited(?:\\s+(?:by|with|for|amt))?|credit\\s+(?:by|of)|deposited(?:\\s+(?:by|with|of))?)\\s*[:\\s]*(?:₹|rs\\.?|inr\\.?)?\\s*([\\d,]+(?:\\.\\d{1,2})?)(?![\\d-/])""",
        RegexOption.IGNORE_CASE
    )
    private val amountRegexUpiAppFallback = Regex(
        """(?:received|recieved|paid\\s+you|sent\\s+you|paid\\s+by)\\s*[:\\s]*(?:₹|rs\\.?|inr\\.?)?\\s*([\\d,]+(?:\\.\\d{1,2})?)(?![\\d-/])""",
        RegexOption.IGNORE_CASE
    )
    private val vpaRegex = Regex("""\\b([a-zA-Z0-9._-]+@[a-zA-Z0-9]{2,})\\b""")
    private val vpaCandidateRegex = Regex("""\\b([a-zA-Z0-9._-]+@[a-zA-Z0-9]{2,})""")
    private val vpaTldTailRegex = Regex("""^\\.[a-zA-Z]{2,}|^[._-]?[a-zA-Z0-9]""")
    private val vpaSenderPrefixRegex = Regex(
        """\\b(?:from|by|sender|payer|paid\\s*by|sent\\s*by|received\\s*from|credited\\s*from|trf\\s*from|transfer\\s*from)\\s*[:=\\-]?\\s*(?:vpa\\s+|upi\\s+)?$""",
        RegexOption.IGNORE_CASE
    )
    private val vpaSlashSenderPrefixRegex = Regex("""upi/(?:p2[am]|cr)?/$""", RegexOption.IGNORE_CASE)
    private val vpaReceiverPrefixRegex = Regex(
        """\\b(?:to|to\\s+your|to\\s+vpa|linked\\s+to|credited\\s+to|paid\\s+to|sent\\s+to|receiver|merchant|your\\s+vpa|your\\s+upi)\\s*[:=\\-]?\\s*(?:vpa\\s+|upi\\s+|a/?c\\s+)?$""",
        RegexOption.IGNORE_CASE
    )

    private val SENDER_APP_VPA_HANDLES = mapOf(
        "okaxis" to "Google Pay",
        "okhdfcbank" to "Google Pay",
        "okicici" to "Google Pay",
        "oksbi" to "Google Pay",
        "paytm" to "Paytm",
        "ptsbi" to "Paytm",
        "ptyes" to "Paytm",
        "ptaxis" to "Paytm",
        "pthdfc" to "Paytm",
        "pticici" to "Paytm",
        "ybl" to "PhonePe",
        "ibl" to "PhonePe",
        "axl" to "PhonePe",
        "apl" to "Amazon Pay",
        "yapl" to "Amazon Pay",
        "rapl" to "Amazon Pay",
        "waaxis" to "WhatsApp Pay",
        "wahdfcbank" to "WhatsApp Pay",
        "waicici" to "WhatsApp Pay",
        "wasbi" to "WhatsApp Pay",
        "upi" to "BHIM",
        "naviaxis" to "Navi",
        "navi" to "Navi",
        "superyes" to "super.money",
        "supermoney" to "super.money",
        "fkaxis" to "Flipkart UPI",
        "ikwik" to "MobiKwik",
        "mbk" to "MobiKwik",
        "fam" to "FamPay",
        "slice" to "Slice",
        "sliceaxis" to "Slice",
        "jupiteraxis" to "Jupiter"
    )

    private val BANK_VPA_HANDLES = mapOf(
        "kotak" to "Kotak UPI",
        "kaypay" to "Kotak UPI",
        "kmb" to "Kotak UPI",
        "hdfcbank" to "HDFC UPI",
        "icici" to "ICICI UPI",
        "sbi" to "SBI UPI",
        "axisbank" to "Axis UPI",
        "axis" to "Axis UPI",
        "yesbank" to "YES Pay",
        "yesbankltd" to "YES Pay",
        "yespay" to "YES Pay",
        "airtel" to "Airtel Pay",
        "airtelpaymentsbank" to "Airtel Pay",
        "jio" to "JioPay",
        "jiopay" to "JioPay",
        "freecharge" to "Freecharge",
        "postbank" to "India Post Payments Bank",
        "barodampay" to "BOB UPI",
        "bob" to "BOB UPI",
        "cnrb" to "Canara UPI",
        "indus" to "IndusInd UPI",
        "federal" to "Federal UPI",
        "fbl" to "Federal UPI",
        "idfcfirst" to "IDFC FIRST UPI",
        "idfcbank" to "IDFC FIRST UPI"
    )

    private val GENERIC_SYSTEM_LABELS = setOf(
        "android", "system", "system ui", "messages", "messaging", "sms", "mms",
        "phone", "dialer", "bol paisa", "soundbox", "upi", "notification", "unknown"
    )
    private val utrRegex = Regex(
        """\\b(?:utr|rrn|ref(?:\\.?\\s*no\\.?)?|refno|txn(?:\\.?\\s*id)?|txnid|order\\s*id|upi\\s*ref|upi/(?:cr|p2[am]))[:.\\s#/-]*((?=[A-Za-z0-9]*\\d)[A-Za-z0-9]{8,24})\\b""",
        RegexOption.IGNORE_CASE
    )
    private val STOP_SENDER_WORDS = setOf(
        "upi", "vpa", "you", "your", "customer", "merchant", "bank", "payment", "payments",
        "money", "credit", "credited", "debit", "debited", "alert", "info", "account",
        "acct", "a/c", "wallet", "rs", "inr", "rupees", "rupee", "utr", "ref", "refno",
        "txn", "txnid", "trf", "transfer", "imps", "neft", "rtgs", "p2a", "p2m", "cr",
        "dr", "na", "null", "none", "phonepe", "phonepe business", "google pay",
        "google pay for business", "gpay", "paytm", "paytm business", "paytm for business",
        "bhim", "bhim upi", "bharatpe", "amazon", "amazon pay", "cred", "whatsapp",
        "whatsapp pay", "navi", "super.money", "sbi", "hdfc", "hdfc bank", "icici",
        "icici bank", "axis", "axis bank", "kotak", "kotak bank", "kotak mahindra",
        "kotak mahindra bank", "kotak811", "kotakb", "bank sms", "sms", "unknown",
        "date", "upi user", "dear", "dear customer", "dear upi user", "money received",
        "payment received", "credit alert", "transaction", "received", "sent", "paid"
    )
    private val labeledSenderRegex = Regex(
        """\\b(?:sender|payer|paid\\s*by|sent\\s*by|received\\s*from|credited\\s*from|trf\\s*from|transfer\\s*from)\\b\\s*[:=\\-]?\\s*(?:vpa\\s+|upi\\s+)?([A-Za-z\\u0900-\\u0DFF][A-Za-z0-9\\u0900-\\u0DFF\\s.'&-]{1,42}?)(?=\\s+(?:via|on|using|utr|ref|refno|txn|upi|for|to|at|in|has|paid|sent|is|date)\\b|[.,!|():;\\n\\r@#/-]|$)""",
        RegexOption.IGNORE_CASE
    )
    private val paidYouSenderRegex = Regex(
        """(?:^|[|\\n\\r\\-–]\\s*)([A-Za-z\\u0900-\\u0DFF][A-Za-z\\u0900-\\u0DFF\\s.']{1,36}?)\\s+(?:has\\s+)?(?:paid|sent)(?:\\s+you)?\\s+(?:₹|rs\\.?|inr\\.?)""",
        RegexOption.IGNORE_CASE
    )
    private val fromBySenderRegex = Regex(
        """\\b(?:from|by)\\s*[:=\\-]?\\s*(?:vpa\\s+|upi\\s+)?([A-Za-z\\u0900-\\u0DFF][A-Za-z\\u0900-\\u0DFF\\s.'&-]{1,40}?)(?=\\s+(?:via|on|using|utr|ref|refno|txn|upi|for|to|at|in|has|paid|sent|is|date)\\b|[.,!|():;\\n\\r@#/-]|$)""",
        RegexOption.IGNORE_CASE
    )
    private val parenSenderRegex = Regex(
        """\\b(?:from|by|vpa)\\s+[^\\n()]{2,45}?\\(([A-Za-z][A-Za-z\\s.'-]{1,35})\\)""",
        RegexOption.IGNORE_CASE
    )
    private val slashChainRegex = Regex(
        """(?:UPI|IMPS|NEFT)/(?:[^/\\r\\n|,;]+/){1,4}[^/\\r\\n|,;]+""",
        RegexOption.IGNORE_CASE
    )
    private val hindiAfterPostposRegex = Regex(
        """(?:पर|द्वारा|में)\\s+([^\\d₹,;:|()\\n\\r]{2,35}?)\\s+से(?=\\s|$|[.,!])"""
    )
    private val hindiDirectRegex = Regex(
        """^((?:[\\u0900-\\u097FA-Za-z]+\\s+){0,2}[\\u0900-\\u097FA-Za-z]+)\\s+से(?=\\s|$|[.,!])"""
    )

    private fun formatSenderDisplayName(raw: String): String {
        val collapsed = raw.trim().replace(Regex("""\\s+"""), " ")
        if (collapsed.isEmpty()) return ""
        val allUpper = Regex("""^[A-Z0-9\\s.'&-]+$""").matches(collapsed) && Regex("""[A-Z]""").containsMatchIn(collapsed)
        val allLower = Regex("""^[a-z\\s.'&-]+$""").matches(collapsed) && Regex("""[a-z]""").containsMatchIn(collapsed)
        if (allUpper || allLower) {
            return collapsed.lowercase(Locale.ROOT)
                .split(" ")
                .filter { it.isNotEmpty() }
                .joinToString(" ") { w -> w[0].uppercaseChar() + w.substring(1) }
        }
        return collapsed
    }

    private fun cleanSenderCandidate(raw: String): String? {
        var s = raw.trim().trim(' ', '.', ',', ':', ';', '|', '-', '_', '/', '(', ')', '[', ']')
        val prefixRe = Regex(
            """^(?:vpa|upi(?:\\s+id)?|qr|a/?c|acct?|account|transfer|trf|by|from)\\b[:.\\s/-]*""",
            RegexOption.IGNORE_CASE
        )
        for (i in 0 until 3) {
            val next = prefixRe.replaceFirst(s, "").trim()
            if (next == s) break
            s = next
        }
        s = s.replace(Regex("""\\s+"""), " ").trim()
        if (s.length < 2 || s.length > 42) return null
        if (!Regex("""[A-Za-z\\u0900-\\u0DFF]""").containsMatchIn(s)) return null
        if (Regex("""^(?:₹|rs\\.?|inr\\.?|\\d)""", RegexOption.IGNORE_CASE).containsMatchIn(s)) return null
        if (s.contains("@")) return null
        if (STOP_SENDER_WORDS.contains(s.lowercase(Locale.ROOT))) return null
        return formatSenderDisplayName(s)
    }

    private fun humanizeVpaHandle(vpa: String): String? {
        val clean = vpa.trim()
        val atIdx = clean.indexOf('@')
        if (atIdx <= 0) return null
        val local = clean.substring(0, atIdx)
        if (Regex("""^\\d{10,12}$""").matches(local)) {
            return local.takeLast(10)
        }
        if (Regex("""^(?:paytmqr|bharatpe|yespay|q\\d+|bp\\.?\\d+)""", RegexOption.IGNORE_CASE).containsMatchIn(local)) {
            return null
        }
        val spaced = local
            .replace(Regex("""[._-]+"""), " ")
            .replace(Regex("""([A-Za-z])\\d+$"""), "$1")
            .trim()
        return cleanSenderCandidate(spaced)
    }

    private fun extractPayerName(title: String, body: String, rawText: String, vpa: String): String {
        val sources = listOf(body, rawText).filter { it.isNotBlank() }
        val strippedRaw = Regex(
            """^(?:phonepe business|phonepe|google pay for business|google pay|gpay|paytm for business|paytm business|paytm|bhim|bharatpe|amazon pay|cred|whatsapp pay|upi)\\s*[-:|–]\\s*""",
            RegexOption.IGNORE_CASE
        ).replaceFirst(rawText, "")
        val vpaTailRe = Regex("""^[._-]?[a-zA-Z0-9._-]*@""")

        for (src in listOf(body, strippedRaw, rawText)) {
            if (src.isBlank()) continue
            for (m in labeledSenderRegex.findAll(src)) {
                val after = src.substring(m.range.last + 1)
                if (vpaTailRe.containsMatchIn(after)) continue
                val cleaned = cleanSenderCandidate(m.groupValues.getOrNull(1).orEmpty())
                if (cleaned != null) return cleaned
            }
        }

        for (src in listOf(strippedRaw, body, title)) {
            if (src.isBlank()) continue
            for (m in paidYouSenderRegex.findAll(src)) {
                val cleaned = cleanSenderCandidate(m.groupValues.getOrNull(1).orEmpty())
                if (cleaned != null) return cleaned
            }
        }

        val cleanTitle = title.trim()
        val cleanBody = body.trim()
        if (
            cleanTitle.isNotEmpty() &&
            cleanBody.isNotEmpty() &&
            !Regex("""[₹\\d@-]|\\b(?:received|credited|alert|payment|transaction|money|bank|sms|upi)\\b""", RegexOption.IGNORE_CASE).containsMatchIn(cleanTitle) &&
            !Regex("""^[A-Z0-9]{4,}$""").matches(cleanTitle) &&
            Regex("""^(?:paid|sent|received|money|payment|₹|rs\\.?|inr\\.?)""", RegexOption.IGNORE_CASE).containsMatchIn(cleanBody)
        ) {
            val titleCandidate = cleanSenderCandidate(cleanTitle)
            if (titleCandidate != null && titleCandidate.split(" ").size <= 4) {
                return titleCandidate
            }
        }

        for (src in sources) {
            for (m in fromBySenderRegex.findAll(src)) {
                val after = src.substring(m.range.last + 1)
                if (vpaTailRe.containsMatchIn(after)) continue
                val cleaned = cleanSenderCandidate(m.groupValues.getOrNull(1).orEmpty())
                if (cleaned != null) return cleaned
            }
        }

        parenSenderRegex.find(rawText)?.groupValues?.getOrNull(1)?.let {
            val cleaned = cleanSenderCandidate(it)
            if (cleaned != null) return cleaned
        }

        for (chainMatch in slashChainRegex.findAll(rawText)) {
            for (part in chainMatch.value.split("/")) {
                if (Regex("""^\\d+$""").matches(part.trim())) continue
                val cleaned = cleanSenderCandidate(part)
                if (cleaned != null) return cleaned
            }
        }

        for (src in sources) {
            val rawHindi = hindiAfterPostposRegex.find(src)?.groupValues?.getOrNull(1)
                ?: hindiDirectRegex.find(src)?.groupValues?.getOrNull(1)
            if (!rawHindi.isNullOrBlank()) {
                val cleaned = cleanSenderCandidate(rawHindi)
                if (cleaned != null) return cleaned
            }
        }

        if (vpa.isNotBlank()) {
            humanizeVpaHandle(vpa)?.let { return it }
        }

        return "Customer"
    }

    private fun inferSmsBankName(lowerText: String): String {
        return when {
            Regex("""\\bkotak(?:811|b|\\s+mahindra|\\s+bank)?\\b|\\bkbank\\b""").containsMatchIn(lowerText) -> "Kotak Bank"
            Regex("""\\bhdfc(?:\\s+bank)?\\b""").containsMatchIn(lowerText) -> "HDFC Bank"
            Regex("""\\bicici(?:\\s+bank)?\\b""").containsMatchIn(lowerText) -> "ICICI Bank"
            Regex("""\\b(?:sbi|state\\s+bank(?:\\s+of\\s+india)?)\\b""").containsMatchIn(lowerText) -> "SBI"
            Regex("""\\baxis(?:\\s+bank)?\\b""").containsMatchIn(lowerText) -> "Axis Bank"
            else -> "Bank SMS"
        }
    }

    private fun cleanDynamicAppLabel(appLabel: String): String? {
        val clean = appLabel.replace(Regex("""\\s+"""), " ").trim()
        if (clean.length < 2 || clean.length > 32) return null
        if (Regex("""^[a-zA-Z0-9_]+(\\.[a-zA-Z0-9_]+)+$""").matches(clean)) return null
        if (GENERIC_SYSTEM_LABELS.contains(clean.lowercase(Locale.ROOT))) return null
        return clean
    }

    fun extractSenderVpa(rawText: String): String {
        if (rawText.isBlank()) return ""
        var fallbackCandidate = ""
        for (match in vpaCandidateRegex.findAll(rawText)) {
            val candidate = match.groupValues.getOrNull(1).orEmpty()
            if (candidate.isEmpty()) continue
            val startIdx = match.range.first
            val endIdx = match.range.last + 1
            val after = if (endIdx < rawText.length) rawText.substring(endIdx) else ""
            if (after.isNotEmpty() && vpaTldTailRegex.containsMatchIn(after)) {
                continue
            }
            val beforeStart = (startIdx - 32).coerceAtLeast(0)
            val before = rawText.substring(beforeStart, startIdx)
            if (vpaReceiverPrefixRegex.containsMatchIn(before)) {
                continue
            }
            if (vpaSenderPrefixRegex.containsMatchIn(before) || vpaSlashSenderPrefixRegex.containsMatchIn(before)) {
                return candidate
            }
            if (fallbackCandidate.isEmpty()) {
                fallbackCandidate = candidate
            }
        }
        return fallbackCandidate
    }

    private fun inferConsumerAppFromText(lowerText: String): String? {
        return when {
            Regex("""\\bphonepe\\b""").containsMatchIn(lowerText) -> "PhonePe"
            Regex("""\\b(?:gpay|google\\s*pay)\\b""").containsMatchIn(lowerText) -> "Google Pay"
            Regex("""\\bpaytm\\b""").containsMatchIn(lowerText) -> "Paytm"
            Regex("""\\bbharatpe\\b""").containsMatchIn(lowerText) -> "BharatPe"
            Regex("""\\bbhim\\b""").containsMatchIn(lowerText) -> "BHIM"
            Regex("""\\bamazon(?:\\s*pay)?\\b""").containsMatchIn(lowerText) -> "Amazon Pay"
            Regex("""\\bcred(?:\\s*(?:upi|pay))?\\b""").containsMatchIn(lowerText) || lowerText.contains("dreamplug") -> "CRED"
            Regex("""\\bwhatsapp(?:\\s*pay)?\\b""").containsMatchIn(lowerText) -> "WhatsApp Pay"
            Regex("""\\bnavi(?:\\s+upi)?\\b""").containsMatchIn(lowerText) -> "Navi"
            Regex("""super\\.money|\\bsupermoney\\b""").containsMatchIn(lowerText) -> "super.money"
            Regex("""\\bmobikwik\\b""").containsMatchIn(lowerText) -> "MobiKwik"
            Regex("""\\bairtel(?:\\s*(?:pay|payments\\s*bank|thanks))?\\b""").containsMatchIn(lowerText) -> "Airtel Pay"
            Regex("""\\b(?:jiopay|jio\\s*pay)\\b""").containsMatchIn(lowerText) -> "JioPay"
            Regex("""\\bfampay\\b""").containsMatchIn(lowerText) -> "FamPay"
            Regex("""\\bfreecharge\\b""").containsMatchIn(lowerText) -> "Freecharge"
            else -> null
        }
    }

    fun inferAppName(
        packageName: String,
        text: String,
        appLabel: String = "",
        senderVpa: String? = null,
        isSmsHint: Boolean = false
    ): String {
        val cleanPkg = packageName.trim()
        val lowerText = text.lowercase(Locale.ROOT)
        val resolvedVpa = senderVpa ?: extractSenderVpa(text)
        val vpaHandle = resolvedVpa.substringAfter('@', "").trim().lowercase(Locale.ROOT)

        // 1. Consumer-app-exclusive sender VPA handle (e.g. rahul@okaxis -> Google Pay)
        if (vpaHandle.isNotEmpty()) {
            SENDER_APP_VPA_HANDLES[vpaHandle]?.let { return it }
        }
        val vpaBankApp = if (vpaHandle.isNotEmpty()) BANK_VPA_HANDLES[vpaHandle] else null

        // 2. Bank SMS alerts: check mentioned UPI app, bank handle, or bank header
        if (cleanPkg.isNotEmpty() && (isSmsHint || isSmsPackage(cleanPkg))) {
            inferConsumerAppFromText(lowerText)?.let { return it }
            if (vpaBankApp != null) return vpaBankApp
            return inferSmsBankName(lowerText)
        }

        // 3. Known payment/bank Android package
        when (cleanPkg) {
            "com.phonepe.app.business", "com.phonepe.app" -> return "PhonePe"
            "com.google.android.apps.nbu.paisa.user",
            "com.google.android.apps.nbu.paisa.merchant" -> return "Google Pay"
            "net.one97.paytm", "com.paytm.business" -> return "Paytm"
            "in.org.npci.upiapp" -> return "BHIM"
            "in.amazon.mShop.android.shopping", "com.amazon.mShop.android.shopping" -> return "Amazon Pay"
            "com.dreamplug.androidapp" -> return "CRED"
            "com.bharatpe.app", "com.bharatpe.merchant", "com.postpe.app" -> return "BharatPe"
            "com.whatsapp" -> return "WhatsApp Pay"
            "com.naviapp" -> return "Navi"
            "money.super.payments" -> return "super.money"
            "com.fampay.in" -> return "FamPay"
            "com.mobikwik_new" -> return "MobiKwik"
            "com.myairtelapp" -> return "Airtel Pay"
            "com.jio.myjio" -> return "JioPay"
            "com.freecharge.android" -> return "Freecharge"
            "com.csam.icici.bank.imobile" -> return "ICICI UPI"
            "com.snapwork.hdfc", "com.hdfcbank.payzapp" -> return "HDFC UPI"
            "com.sbi.lotusintouch", "com.sbi.upi" -> return "SBI UPI"
            "com.axis.mobile" -> return "Axis UPI"
            "com.kotak.bank.mobile",
            "com.kotak811mobilebankingapp.instantsavingsupiscanandpayrecharge",
            "com.msf.kbank.mobile" -> return "Kotak UPI"
        }

        // 4. Keywords in package/text or bank VPA handle
        val combined = (cleanPkg + " " + lowerText).lowercase(Locale.ROOT)
        inferConsumerAppFromText(combined)?.let { return it }
        if (vpaBankApp != null) return vpaBankApp
        if (Regex("""\\bkotak(?:811|b|\\s+mahindra|\\s+bank)?\\b|\\bkbank\\b""").containsMatchIn(combined)) return "Kotak UPI"
        if (Regex("""\\bhdfc(?:\\s+bank|\\s+upi)?\\b""").containsMatchIn(combined)) return "HDFC UPI"
        if (Regex("""\\bicici(?:\\s+bank|\\s+upi)?\\b""").containsMatchIn(combined)) return "ICICI UPI"
        if (Regex("""\\b(?:sbi|yono)\\b""").containsMatchIn(combined)) return "SBI UPI"
        if (Regex("""\\baxis(?:\\s+bank|\\s+upi)?\\b""").containsMatchIn(combined)) return "Axis UPI"

        // 5. Dynamic OS installed application label for any unlisted UPI/bank app
        cleanDynamicAppLabel(appLabel)?.let { return it }

        if (Regex("""\\ba/?c\\b|\\bacct?\\b|\\baccount\\b""").containsMatchIn(combined)) {
            return inferSmsBankName(lowerText)
        }
        return "UPI"
    }

    fun inspectCredit(
        packageName: String,
        title: String,
        body: String,
        appLabel: String = "",
        isSmsHint: Boolean = false
    ): NativeParseOutcome {
        val rawText = listOf(title.trim(), body.trim())
            .filter { it.isNotEmpty() }
            .distinct()
            .joinToString(" - ")
        if (rawText.isBlank()) {
            return NativeParseOutcome(rejectionReason = "Empty text")
        }

        if (redactedRegex.containsMatchIn(rawText)) {
            return NativeParseOutcome(
                rejectionReason = "Blocked by Android 15 Sensitive Content filter",
                isSensitiveRedacted = true
            )
        }

        val isSmsPkg = isSmsHint || isSmsPackage(packageName)
        if (isSmsPkg && title.isNotBlank() && promoSmsHeaderRegex.matches(title.trim())) {
            return NativeParseOutcome(rejectionReason = "Promotional SMS (-P) ignored")
        }

        if (isSmsPkg && title.isNotBlank()) {
            val compactSender = title.replace(Regex("""[\\s\\-()]"""), "")
            if (personalMobileTitleRegex.matches(compactSender)) {
                return NativeParseOutcome(rejectionReason = "Personal SMS sender ignored")
            }
        }

        if (promoOfferOrSpamRegex.containsMatchIn(rawText)) {
            return NativeParseOutcome(rejectionReason = "Promotional offer, cashback, loan, or non-payment alert ignored")
        }

        if (debitRegex.containsMatchIn(rawText)) {
            return NativeParseOutcome(rejectionReason = "Debit, request, OTP, settlement, or failed alert ignored")
        }

        if (isSmsPkg) {
            if (nonBankSmsContextRegex.containsMatchIn(rawText)) {
                return NativeParseOutcome(rejectionReason = "Non-bank recharge, wallet, bill, or order SMS ignored")
            }
            if (!bankSmsAccountRefRegex.containsMatchIn(rawText)) {
                return NativeParseOutcome(rejectionReason = "SMS missing explicit bank account reference")
            }
            if (!bankSmsCreditRegex.containsMatchIn(rawText)) {
                return NativeParseOutcome(rejectionReason = "SMS missing bank account credit confirmation")
            }
        }

        val hasCredit = if (isSmsPkg) true else creditRegex.containsMatchIn(rawText)

        val knownUpiShortFormat =
            !isSmsPkg &&
            KNOWN_UPI_PACKAGES.contains(packageName) &&
            amountRegexPrimary.containsMatchIn(rawText) &&
            (knownUpiPaidShortRegex.containsMatchIn(rawText) || knownUpiFromShortRegex.containsMatchIn(rawText))

        if (!hasCredit && !knownUpiShortFormat) {
            return NativeParseOutcome(rejectionReason = "No incoming payment credit keyword")
        }

        if (!signalRegex.containsMatchIn(rawText)) {
            return NativeParseOutcome(rejectionReason = "Missing currency or UPI/account signal")
        }

        val preBalanceText = rawText.split(balanceSectionSplitRegex, limit = 2).firstOrNull()?.takeIf { it.isNotBlank() } ?: rawText
        var amount = 0.0
        for (scanText in listOf(preBalanceText, rawText)) {
            val primaryMatch = amountRegexPrimary.find(scanText)
            val fallbackMatch = if (primaryMatch == null) {
                amountRegexCreditFallback.find(scanText)
                    ?: if (!isSmsPkg) amountRegexUpiAppFallback.find(scanText) else null
            } else {
                null
            }
            val candidateMatch = primaryMatch ?: fallbackMatch
            val cleaned = candidateMatch?.groupValues?.getOrNull(1)?.replace(",", "")
            val parsedVal = cleaned?.toDoubleOrNull()
            if (parsedVal != null && parsedVal.isFinite() && parsedVal > 0.0 && (primaryMatch != null || parsedVal < 10_000_000.0)) {
                amount = (parsedVal * 100.0).roundToInt() / 100.0
                break
            }
        }
        if (amount <= 0.0) {
            return NativeParseOutcome(rejectionReason = "No positive INR amount found")
        }
        val vpa = extractSenderVpa(rawText)
        val payerName = extractPayerName(title, body, rawText, vpa)
        val extractedUtr = utrRegex.find(rawText)?.groupValues?.getOrNull(1)
        val hasExplicitUtr = !extractedUtr.isNullOrBlank()
        val utr = extractedUtr ?: ("NTF" + System.currentTimeMillis().toString().takeLast(10))

        return NativeParseOutcome(
            payment = ParsedNativeUpiPayment(
                amount = amount,
                payerName = payerName,
                payerVpa = vpa,
                appName = inferAppName(packageName, rawText, appLabel, vpa, isSmsPkg),
                utr = utr,
                hasExplicitUtr = hasExplicitUtr,
                rawText = rawText
            )
        )
    }

    fun parseCredit(packageName: String, title: String, body: String, appLabel: String = "", isSmsHint: Boolean = false): ParsedNativeUpiPayment? {
        return inspectCredit(packageName, title, body, appLabel, isSmsHint).payment
    }

    private val SMS_PACKAGES = setOf(
        "sms.bank",
        "com.google.android.apps.messaging",
        "com.samsung.android.messaging",
        "com.android.mms",
        "com.oplus.mms",
        "com.coloros.mms",
        "com.oneplus.mms",
        "com.miui.mms",
        "com.xiaomi.mms",
        "com.heytap.mms",
        "com.vivo.mms",
        "com.android.messaging",
        "com.motorola.messaging",
        "com.sonyericsson.conversations",
        "com.transsion.mms",
        "com.truecaller",
        "com.microsoft.android.smsorganizer",
        "org.fossify.messages",
        "com.simplemobiletools.smsmessenger",
        "com.moez.qksms",
        "com.textra"
    )

    fun isKnownUpiAppPackage(packageName: String): Boolean {
        return KNOWN_UPI_PACKAGES.contains(packageName.trim().lowercase(Locale.ROOT))
    }

    fun isSmsPackage(packageName: String): Boolean {
        return SMS_PACKAGES.contains(packageName.trim().lowercase(Locale.ROOT))
    }
}
`;
}

function buildSoundboxAudioPlayerKt(packageName) {
    return `package ${escapeKotlinPackage(packageName)}.soundbox

import android.content.Context
import android.database.ContentObserver
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.PlaybackParams
import android.media.audiofx.LoudnessEnhancer
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice
import java.io.File
import java.util.Locale
import java.util.concurrent.ConcurrentLinkedQueue

object SoundboxAudioPlayer {
    private const val APP_GAIN_MILLIBELS = 1800

    data class VolumeStatus(
        val percent: Int,
        val current: Int,
        val max: Int,
        val isFixed: Boolean,
        val dndBlocked: Boolean
    )

    data class SpeechTask(
        val text: String,
        val fallbackEnglishText: String,
        val langTag: String,
        val rate: Float,
        val pitch: Float,
        val playChime: Boolean,
        val isFallbackAttempt: Boolean = false,
        val preferOfflineOnly: Boolean = false
    )

    private val queue = ConcurrentLinkedQueue<SpeechTask>()
    private val mainHandler = Handler(Looper.getMainLooper())
    private val lock = Any()

    private var appContext: Context? = null
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var ttsInitializing = false
    private var isBusy = false
    private var currentTask: SpeechTask? = null
    private var pendingTaskAwaitingInit: SpeechTask? = null
    private var activeWakeLock: PowerManager.WakeLock? = null
    private var activeFocusRequest: Any? = null
    private var savedMusicVolumeForRestore: Int? = null
    private var watchdogRunnable: Runnable? = null
    private var initWaitRunnable: Runnable? = null
    private var synthTimeoutRunnable: Runnable? = null
    private var volumeObserver: ContentObserver? = null
    private var volumeCheckRunnable: Runnable? = null

    private var pendingSynthUtteranceId: String? = null
    private var pendingSynthFile: File? = null
    @Volatile
    private var pendingSynthPlaybackPitch: Float = 1.0f
    @Volatile
    private var activeTaskUsedNetworkVoice: Boolean = false
    private var chimeMediaPlayer: MediaPlayer? = null
    private var chimeEnhancer: LoudnessEnhancer? = null
    private var ttsMediaPlayer: MediaPlayer? = null
    private var ttsEnhancer: LoudnessEnhancer? = null
    private var activeSynthFileForPlayer: File? = null

    fun getMediaVolumePercent(context: Context): Int {
        return try {
            val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            val current = am.getStreamVolume(AudioManager.STREAM_MUSIC)
            val max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
            (current * 100) / max
        } catch (_: Exception) {
            100
        }
    }

    /**
     * Never changes system volume automatically. When force=true (manual UI tap),
     * raises system STREAM_MUSIC once on explicit user request; otherwise passively reads status.
     */
    fun ensureFullMediaVolume(
        context: Context,
        respectAutoToggle: Boolean = true
    ): VolumeStatus {
        val ctx = context.applicationContext
        return try {
            val am = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            val max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
            val isFixed = am.isVolumeFixed
            val before = am.getStreamVolume(AudioManager.STREAM_MUSIC)

            if (isFixed) {
                return VolumeStatus(100, max, max, isFixed = true, dndBlocked = false)
            }
            if (respectAutoToggle || am.mode != AudioManager.MODE_NORMAL) {
                return VolumeStatus((before * 100) / max, before, max, isFixed = false, dndBlocked = false)
            }

            var dndBlocked = false
            if (before < max) {
                try {
                    am.setStreamVolume(AudioManager.STREAM_MUSIC, max, 0)
                } catch (_: SecurityException) {
                    dndBlocked = true
                } catch (_: Exception) {}
            }
            val after = am.getStreamVolume(AudioManager.STREAM_MUSIC)
            VolumeStatus((after * 100) / max, after, max, isFixed = false, dndBlocked = dndBlocked)
        } catch (_: Exception) {
            VolumeStatus(100, 15, 15, isFixed = false, dndBlocked = false)
        }
    }

    /**
     * Passively observes system volume changes to update the app UI without ever mutating system volume.
     */
    fun registerVolumeGuard(context: Context) {
        val ctx = context.applicationContext
        synchronized(lock) {
            if (volumeObserver != null) return
            val observer = object : ContentObserver(mainHandler) {
                override fun onChange(selfChange: Boolean, uri: Uri?) {
                    super.onChange(selfChange, uri)
                    volumeCheckRunnable?.let { mainHandler.removeCallbacks(it) }
                    val check = Runnable {
                        UpiNotificationModule.emitVolumeChanged(getMediaVolumePercent(ctx))
                    }
                    volumeCheckRunnable = check
                    mainHandler.postDelayed(check, 150L)
                }
            }
            try {
                ctx.contentResolver.registerContentObserver(
                    Settings.System.CONTENT_URI,
                    true,
                    observer
                )
                volumeObserver = observer
            } catch (_: Exception) {}
        }
    }

    fun unregisterVolumeGuard(context: Context) {
        val ctx = context.applicationContext
        synchronized(lock) {
            volumeCheckRunnable?.let { mainHandler.removeCallbacks(it) }
            volumeCheckRunnable = null
            volumeObserver?.let { obs ->
                try {
                    ctx.contentResolver.unregisterContentObserver(obs)
                } catch (_: Exception) {}
            }
            volumeObserver = null
        }
    }

    private fun attachAppLoudnessBoost(ctx: Context, audioSessionId: Int): LoudnessEnhancer? {
        if (!UpiNotificationModule.isAutoMaxVolumeEnabled(ctx)) return null
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.KITKAT || audioSessionId <= 0) return null
        return try {
            LoudnessEnhancer(audioSessionId).apply {
                setTargetGain(APP_GAIN_MILLIBELS)
                enabled = true
            }
        } catch (_: Exception) {
            null
        }
    }

    /**
     * Resolves stream + usage strictly for this app without modifying any OS volume slider.
     * Uses USAGE_MEDIA + LoudnessEnhancer normally, and falls back to USAGE_ALARM only when
     * phone speaker media is muted (0%) and not in silent ringer mode or on Bluetooth audio.
     */
    private fun resolveAppAudioRouting(ctx: Context): Pair<Int, Int> {
        return try {
            val am = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            val musicVol = am.getStreamVolume(AudioManager.STREAM_MUSIC)
            val alarmVol = am.getStreamVolume(AudioManager.STREAM_ALARM)
            val appBoost = UpiNotificationModule.isAutoMaxVolumeEnabled(ctx)
            val isBtConnected = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.getDevices(AudioManager.GET_DEVICES_OUTPUTS).any { dev ->
                    dev.type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP ||
                        dev.type == AudioDeviceInfo.TYPE_BLE_HEADSET ||
                        dev.type == AudioDeviceInfo.TYPE_BLE_SPEAKER
                }
            } else {
                @Suppress("DEPRECATION")
                am.isBluetoothA2dpOn
            }
            val isSilent = am.ringerMode == AudioManager.RINGER_MODE_SILENT
            if (musicVol <= 0 && appBoost && !isBtConnected && alarmVol > 0 && !isSilent) {
                Pair(AudioManager.STREAM_ALARM, AudioAttributes.USAGE_ALARM)
            } else {
                Pair(AudioManager.STREAM_MUSIC, AudioAttributes.USAGE_MEDIA)
            }
        } catch (_: Exception) {
            Pair(AudioManager.STREAM_MUSIC, AudioAttributes.USAGE_MEDIA)
        }
    }

    private fun releaseChimeResourcesLocked() {
        releaseEnhancer(chimeEnhancer)
        chimeEnhancer = null
        try { chimeMediaPlayer?.stop() } catch (_: Exception) {}
        try { chimeMediaPlayer?.release() } catch (_: Exception) {}
        chimeMediaPlayer = null
    }

    private fun releaseEnhancer(enhancer: LoudnessEnhancer?) {
        if (enhancer == null) return
        try { enhancer.enabled = false } catch (_: Exception) {}
        try { enhancer.release() } catch (_: Exception) {}
    }

    fun speak(
        context: Context,
        text: String,
        fallbackEnglishText: String,
        langTag: String,
        rate: Float = 0.95f,
        pitch: Float = 1.0f,
        playChime: Boolean = true
    ) {
        val ctx = context.applicationContext
        synchronized(lock) {
            appContext = ctx
            queue.add(
                SpeechTask(
                    text = text,
                    fallbackEnglishText = fallbackEnglishText.ifBlank { text },
                    langTag = langTag.ifBlank { "en-IN" },
                    rate = rate.coerceIn(0.5f, 1.8f),
                    pitch = pitch.coerceIn(0.6f, 1.6f),
                    playChime = playChime,
                    isFallbackAttempt = false
                )
            )
            acquireWakeLock(ctx)
        }
        mainHandler.post {
            ensureTtsInitializedOnMain(ctx)
            processNextOnMain()
        }
    }

    fun playChimeOnly(context: Context) {
        val ctx = context.applicationContext
        mainHandler.post {
            acquireWakeLock(ctx)
            requestFocus(ctx)
            boostMusicVolumeTemporarily(ctx)
            playChimeInternal(ctx) {
                releaseAudioFocusAndWakeLock()
            }
        }
    }

    fun stopAll() {
        synchronized(lock) {
            queue.clear()
            pendingTaskAwaitingInit = null
            currentTask = null
            isBusy = false
            cancelWatchdog()
            cancelInitWait()
            cancelSynthTimeout()
            pendingSynthUtteranceId = null
            try { pendingSynthFile?.delete() } catch (_: Exception) {}
            pendingSynthFile = null
            releaseChimeResourcesLocked()
            releaseTtsPlayerLocked()
            try {
                tts?.stop()
            } catch (_: Exception) {}
            releaseAudioFocusAndWakeLock()
        }
    }

    private fun releaseTtsPlayerLocked() {
        releaseEnhancer(ttsEnhancer)
        ttsEnhancer = null
        try { ttsMediaPlayer?.stop() } catch (_: Exception) {}
        try { ttsMediaPlayer?.release() } catch (_: Exception) {}
        ttsMediaPlayer = null
        try { activeSynthFileForPlayer?.delete() } catch (_: Exception) {}
        activeSynthFileForPlayer = null
    }

    private fun ensureTtsInitializedOnMain(ctx: Context) {
        synchronized(lock) {
            if (ttsReady || ttsInitializing) return
            ttsInitializing = true
        }
        try {
            var createdEngine: TextToSpeech? = null
            createdEngine = TextToSpeech(ctx) { status ->
                var waitingTask: SpeechTask? = null
                synchronized(lock) {
                    ttsInitializing = false
                    ttsReady = (status == TextToSpeech.SUCCESS)
                    if (ttsReady) {
                        tts?.setAudioAttributes(
                            AudioAttributes.Builder()
                                .setUsage(AudioAttributes.USAGE_MEDIA)
                                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                                .build()
                        )
                        tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                            override fun onStart(utteranceId: String?) {}

                            override fun onDone(utteranceId: String?) {
                                val synthFile: File?
                                val playbackPitch: Float
                                synchronized(lock) {
                                    if (utteranceId != null && utteranceId == pendingSynthUtteranceId) {
                                        synthFile = pendingSynthFile
                                        playbackPitch = pendingSynthPlaybackPitch
                                        pendingSynthUtteranceId = null
                                        pendingSynthFile = null
                                        pendingSynthPlaybackPitch = 1.0f
                                        cancelSynthTimeout()
                                    } else {
                                        synthFile = null
                                        playbackPitch = 1.0f
                                    }
                                }
                                if (synthFile != null) {
                                    mainHandler.post { playSynthesizedFileOnMain(synthFile, playbackPitch) }
                                } else {
                                    finishCurrentTask()
                                }
                            }

                            @Deprecated("Deprecated in Java")
                            override fun onError(utteranceId: String?) {
                                handleTtsProgressError(utteranceId)
                            }

                            override fun onError(utteranceId: String?, errorCode: Int) {
                                handleTtsProgressError(utteranceId)
                            }

                            override fun onStop(utteranceId: String?, interrupted: Boolean) {
                                val wasSynth: Boolean
                                synchronized(lock) {
                                    wasSynth = utteranceId != null && utteranceId == pendingSynthUtteranceId
                                    if (wasSynth) {
                                        cancelSynthTimeout()
                                        pendingSynthUtteranceId = null
                                        try { pendingSynthFile?.delete() } catch (_: Exception) {}
                                        pendingSynthFile = null
                                    }
                                }
                                finishCurrentTask()
                            }
                        })
                        waitingTask = pendingTaskAwaitingInit
                        pendingTaskAwaitingInit = null
                        cancelInitWait()
                    } else {
                        if (tts === createdEngine) {
                            tts = null
                        }
                        try { createdEngine?.shutdown() } catch (_: Exception) {}
                        pendingTaskAwaitingInit = null
                        cancelInitWait()
                        currentTask = null
                        queue.clear()
                        isBusy = false
                        releaseAudioFocusAndWakeLock()
                    }
                }
                if (ttsReady) {
                    mainHandler.post {
                        if (waitingTask != null) {
                            dispatchTts(waitingTask!!)
                        } else {
                            processNextOnMain()
                        }
                    }
                }
            }
            synchronized(lock) {
                tts = createdEngine
            }
        } catch (_: Exception) {
            synchronized(lock) {
                ttsInitializing = false
                ttsReady = false
            }
        }
    }

    private fun handleTtsProgressError(utteranceId: String?) {
        val wasSynth: Boolean
        val retryOfflineTask: SpeechTask?
        synchronized(lock) {
            wasSynth = utteranceId != null && utteranceId == pendingSynthUtteranceId
            if (wasSynth) {
                cancelSynthTimeout()
                pendingSynthUtteranceId = null
                try { pendingSynthFile?.delete() } catch (_: Exception) {}
                pendingSynthFile = null
            }
            val cur = currentTask
            if (cur != null && activeTaskUsedNetworkVoice && !cur.preferOfflineOnly) {
                cancelWatchdog()
                retryOfflineTask = cur.copy(playChime = false, preferOfflineOnly = true)
                currentTask = retryOfflineTask
            } else {
                retryOfflineTask = null
            }
        }
        if (retryOfflineTask != null) {
            mainHandler.post { dispatchTts(retryOfflineTask) }
        } else if (wasSynth) {
            mainHandler.post { dispatchDirectFallbackOnMain() }
        } else {
            handleUtteranceError()
        }
    }

    private fun handleUtteranceError() {
        val retryTask: SpeechTask?
        synchronized(lock) {
            val cur = currentTask
            if (cur != null && !cur.isFallbackAttempt && cur.fallbackEnglishText.isNotBlank() && cur.fallbackEnglishText != cur.text) {
                cancelWatchdog()
                retryTask = cur.copy(
                    text = cur.fallbackEnglishText,
                    langTag = "en-IN",
                    playChime = false,
                    isFallbackAttempt = true
                )
                currentTask = retryTask
            } else {
                retryTask = null
            }
        }
        if (retryTask != null) {
            mainHandler.post { dispatchTts(retryTask) }
        } else {
            finishCurrentTask()
        }
    }

    private fun processNextOnMain() {
        val ctx: Context
        val task: SpeechTask
        synchronized(lock) {
            if (isBusy) return
            val next = queue.poll() ?: run {
                currentTask = null
                releaseAudioFocusAndWakeLock()
                return
            }
            ctx = appContext ?: return
            task = next
            currentTask = task
            isBusy = true
            acquireWakeLock(ctx)
            requestFocus(ctx)
            boostMusicVolumeTemporarily(ctx)
        }

        if (task.playChime) {
            playChimeInternal(ctx) {
                speakTaskText(ctx, task)
            }
        } else {
            speakTaskText(ctx, task)
        }
    }

    private fun playChimeInternal(ctx: Context, onFinished: () -> Unit) {
        var finished = false
        val completeOnce: () -> Unit = {
            if (!finished) {
                finished = true
                synchronized(lock) {
                    releaseChimeResourcesLocked()
                }
                onFinished()
            }
        }

        val fallbackTimer = Runnable {
            synchronized(lock) {
                releaseChimeResourcesLocked()
            }
            completeOnce()
        }
        mainHandler.postDelayed(fallbackTimer, 1200L)

        try {
            val resId = ctx.resources.getIdentifier("soundbox_chime", "raw", ctx.packageName)
            if (resId == 0) {
                mainHandler.removeCallbacks(fallbackTimer)
                completeOnce()
                return
            }

            synchronized(lock) {
                releaseChimeResourcesLocked()
            }
            val (_, audioUsage) = resolveAppAudioRouting(ctx)
            val player = MediaPlayer()
            player.setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(audioUsage)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build()
            )
            val afd = ctx.resources.openRawResourceFd(resId)
            try {
                player.setDataSource(afd.fileDescriptor, afd.startOffset, afd.length)
            } finally {
                try { afd.close() } catch (_: Exception) {}
            }
            player.setOnCompletionListener {
                mainHandler.removeCallbacks(fallbackTimer)
                synchronized(lock) {
                    releaseChimeResourcesLocked()
                }
                completeOnce()
            }
            player.setOnErrorListener { _, _, _ ->
                mainHandler.removeCallbacks(fallbackTimer)
                synchronized(lock) {
                    releaseChimeResourcesLocked()
                }
                completeOnce()
                true
            }
            player.prepare()
            player.setVolume(1.0f, 1.0f)
            val enhancer = attachAppLoudnessBoost(ctx, player.audioSessionId)
            synchronized(lock) {
                chimeMediaPlayer = player
                chimeEnhancer = enhancer
            }
            player.start()
        } catch (_: Exception) {
            mainHandler.removeCallbacks(fallbackTimer)
            synchronized(lock) {
                releaseChimeResourcesLocked()
            }
            completeOnce()
        }
    }

    private fun speakTaskText(ctx: Context, task: SpeechTask) {
        synchronized(lock) {
            if (!ttsReady || tts == null) {
                pendingTaskAwaitingInit = task
                cancelInitWait()
                val timeout = Runnable {
                    var timedOutTask: SpeechTask? = null
                    var staleEngine: TextToSpeech? = null
                    synchronized(lock) {
                        if (pendingTaskAwaitingInit != null) {
                            timedOutTask = pendingTaskAwaitingInit
                            pendingTaskAwaitingInit = null
                            ttsInitializing = false
                            ttsReady = false
                            staleEngine = tts
                            tts = null
                        }
                    }
                    if (staleEngine != null) {
                        try { staleEngine?.stop() } catch (_: Exception) {}
                        try { staleEngine?.shutdown() } catch (_: Exception) {}
                    }
                    val captured = timedOutTask
                    if (captured != null) {
                        if (captured.playChime) {
                            playChimeInternal(ctx) { finishCurrentTask() }
                        } else {
                            finishCurrentTask()
                        }
                    }
                }
                initWaitRunnable = timeout
                mainHandler.postDelayed(timeout, 8000L)
                ensureTtsInitializedOnMain(ctx)
                return
            }
        }
        dispatchTts(task)
    }

    private fun cancelInitWait() {
        initWaitRunnable?.let { mainHandler.removeCallbacks(it) }
        initWaitRunnable = null
    }

    private fun cancelSynthTimeout() {
        synthTimeoutRunnable?.let { mainHandler.removeCallbacks(it) }
        synthTimeoutRunnable = null
    }

    private fun resolveSpeechLocaleAndText(engine: TextToSpeech, task: SpeechTask): Pair<Locale, String> {
        val effectiveTag = VoiceTemplates.resolveTtsLocaleTag(task.langTag)
        val requestedLocale = Locale.forLanguageTag(effectiveTag)
        val avail = try {
            engine.isLanguageAvailable(requestedLocale)
        } catch (_: Exception) {
            TextToSpeech.LANG_MISSING_DATA
        }

        var spokenText = task.text
        var targetLocale = requestedLocale

        if (avail < TextToSpeech.LANG_AVAILABLE && !effectiveTag.startsWith("en", ignoreCase = true)) {
            val enIn = Locale.forLanguageTag("en-IN")
            val enAvail = try {
                engine.isLanguageAvailable(enIn)
            } catch (_: Exception) {
                TextToSpeech.LANG_MISSING_DATA
            }
            targetLocale = if (enAvail >= TextToSpeech.LANG_AVAILABLE) enIn else Locale.US
            spokenText = task.fallbackEnglishText
        }
        return Pair(targetLocale, spokenText)
    }

    private fun dispatchTts(task: SpeechTask) {
        val engine = tts
        val ctx = appContext
        if (engine == null || ctx == null) {
            finishCurrentTask()
            return
        }

        synchronized(lock) {
            releaseTtsPlayerLocked()
            cancelSynthTimeout()
            pendingSynthUtteranceId = null
            pendingSynthPlaybackPitch = 1.0f
            activeTaskUsedNetworkVoice = false
            try { pendingSynthFile?.delete() } catch (_: Exception) {}
            pendingSynthFile = null
        }

        val (targetLocale, spokenText) = resolveSpeechLocaleAndText(engine, task)

        val dspPitch = try {
            applyVoiceAndTone(engine, ctx, targetLocale, task)
        } catch (_: Exception) {
            1.0f
        }
        val selectedVoice = try { engine.voice } catch (_: Exception) { null }
        val usingNetVoice = selectedVoice?.isNetworkConnectionRequired == true
        activeTaskUsedNetworkVoice = usingNetVoice

        val useAppBoost = UpiNotificationModule.isAutoMaxVolumeEnabled(ctx) &&
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP
        val useDspShift = dspPitch != 1.0f &&
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.M

        if (useAppBoost || useDspShift) {
            val uttId = "syn_\${System.currentTimeMillis()}"
            val wavFile = File(ctx.cacheDir, "sb_\${uttId}.wav")
            synchronized(lock) {
                pendingSynthUtteranceId = uttId
                pendingSynthFile = wavFile
                pendingSynthPlaybackPitch = dspPitch
            }
            val synthTimeout = Runnable {
                val timedOut: Boolean
                val retryOfflineTask: SpeechTask?
                synchronized(lock) {
                    timedOut = pendingSynthUtteranceId == uttId
                    if (timedOut) {
                        pendingSynthUtteranceId = null
                        pendingSynthPlaybackPitch = 1.0f
                        try { pendingSynthFile?.delete() } catch (_: Exception) {}
                        pendingSynthFile = null
                        val cur = currentTask
                        retryOfflineTask = if (cur != null && activeTaskUsedNetworkVoice && !cur.preferOfflineOnly) {
                            cur.copy(playChime = false, preferOfflineOnly = true)
                        } else {
                            null
                        }
                        if (retryOfflineTask != null) {
                            currentTask = retryOfflineTask
                        }
                    } else {
                        retryOfflineTask = null
                    }
                }
                if (timedOut) {
                    if (retryOfflineTask != null) {
                        dispatchTts(retryOfflineTask)
                    } else {
                        dispatchDirectSpeak(engine, spokenText)
                    }
                }
            }
            synthTimeoutRunnable = synthTimeout
            mainHandler.postDelayed(synthTimeout, 6500L)
            scheduleWatchdog(uttId)

            val res = try {
                engine.synthesizeToFile(spokenText, Bundle(), wavFile, uttId)
            } catch (_: Exception) {
                TextToSpeech.ERROR
            }
            if (res == TextToSpeech.SUCCESS) {
                return
            }
            synchronized(lock) {
                cancelSynthTimeout()
                pendingSynthUtteranceId = null
                pendingSynthPlaybackPitch = 1.0f
                try { wavFile.delete() } catch (_: Exception) {}
                pendingSynthFile = null
            }
        }

        dispatchDirectSpeak(engine, spokenText)
    }

    private fun inferVoiceGender(voice: Voice): String {
        val features = try {
            voice.features?.map { it.lowercase(Locale.ROOT) }?.toSet() ?: emptySet()
        } catch (_: Exception) {
            emptySet()
        }
        val nameLower = (voice.name ?: "").lowercase(Locale.ROOT)
        val tokens = nameLower.split('-', '_', '#', '.', ' ', ':')
            .filter { it.isNotBlank() }
            .toSet()

        val explicitFemaleWords = setOf("female", "woman", "girl")
        val explicitMaleWords = setOf("male", "man", "boy")

        if (features.any { it.contains("female") } ||
            tokens.any { it in explicitFemaleWords || it.startsWith("smtf") }
        ) {
            return "female"
        }
        if (features.any { !it.contains("female") && it.contains("male") } ||
            tokens.any { it in explicitMaleWords || it.startsWith("smtm") }
        ) {
            return "male"
        }

        val femaleTokens = setOf(
            "ahp", "cxx", "ena", "enc",
            "hia", "hic", "hid",
            "taf", "tef", "bnf", "mrf", "guf", "knf", "mlf", "paf", "orf",
            "lekha", "vani", "isha", "sangeeta", "neerja", "swara",
            "sapna", "kavya", "pallavi", "shruti", "dhwani", "tanisha", "tanishaa",
            "aarti", "aditi", "raveena", "kajal", "aarohi", "sobhana", "vaani"
        )
        val maleTokens = setOf(
            "end", "ene",
            "hie",
            "tag", "tem", "bnm", "mrm", "gum", "knm", "mlm", "pam", "orm",
            "rishi", "prabhat", "madhur", "manohar", "niranjan", "valluvar",
            "mohan", "gagan", "bashkar", "bhaskar", "ojas", "midhun"
        )

        if (tokens.any { it in femaleTokens }) {
            return "female"
        }
        if (tokens.any { it in maleTokens }) {
            return "male"
        }
        return "unknown"
    }

    private fun voiceActorBaseKey(voiceName: String?): String {
        val lower = (voiceName ?: "").trim().lowercase(Locale.ROOT)
        if (lower.isEmpty()) return ""
        return lower
            .removeSuffix("-local")
            .removeSuffix("-network")
            .removeSuffix("_local")
            .removeSuffix("_network")
    }

    private fun applyVoiceAndTone(
        engine: TextToSpeech,
        ctx: Context,
        targetLocale: Locale,
        task: SpeechTask,
        allowDspFallback: Boolean = true
    ): Float {
        engine.language = targetLocale
        val preferredVoiceName = UpiNotificationModule.getVoiceName(ctx)
        val preferredGender = UpiNotificationModule.getVoiceGender(ctx)
        val fallbackPitch = UpiNotificationModule.getVoiceFallbackPitch(ctx)
        val variantIndex = UpiNotificationModule.getVoiceVariantIndex(ctx)

        val candidates = try {
            engine.voices?.filter { voice ->
                val features = try {
                    voice.features?.map { it.lowercase(Locale.ROOT) }?.toSet() ?: emptySet()
                } catch (_: Exception) {
                    emptySet()
                }
                !features.contains("notinstalled") &&
                    (!task.preferOfflineOnly || !voice.isNetworkConnectionRequired) &&
                    voice.locale?.language.equals(targetLocale.language, ignoreCase = true)
            } ?: emptyList()
        } catch (_: Exception) {
            emptyList()
        }

        if (!preferredVoiceName.isNullOrBlank()) {
            val matched = candidates.firstOrNull { it.name == preferredVoiceName }
            if (matched != null) {
                engine.voice = matched
            }
            engine.setSpeechRate(task.rate)
            engine.setPitch(task.pitch)
            return 1.0f
        }

        val sortedCandidates = candidates.sortedWith(
            compareByDescending<Voice> { it.locale?.country.equals(targetLocale.country, ignoreCase = true) }
                .thenByDescending { !it.isNetworkConnectionRequired }
                .thenByDescending { it.quality }
                .thenBy { it.name ?: "" }
        )

        val distinctActors = mutableListOf<Voice>()
        val seenActorKeys = HashSet<String>()
        for (v in sortedCandidates) {
            val key = voiceActorBaseKey(v.name).ifEmpty { (v.name ?: "").lowercase(Locale.ROOT) }
            if (seenActorKeys.add(key)) {
                distinctActors.add(v)
            }
        }

        var selectedTtsPitch = task.pitch
        var dspPitch = 1.0f
        if (preferredGender == "female" || preferredGender == "male") {
            val sameGenderPool = distinctActors.filter {
                inferVoiceGender(it) == preferredGender
            }
            if (sameGenderPool.isNotEmpty()) {
                val chosen = sameGenderPool[variantIndex % sameGenderPool.size]
                engine.voice = chosen
                selectedTtsPitch = if (sameGenderPool.size > 1) 1.0f else task.pitch
            } else {
                val oppositeGender = if (preferredGender == "male") "female" else "male"
                val fallbackPool = distinctActors.filter { inferVoiceGender(it) != oppositeGender }
                    .ifEmpty { distinctActors }
                val offsetIdx = if (preferredGender == "male" && fallbackPool.size > 1) {
                    variantIndex + fallbackPool.size - 1
                } else {
                    variantIndex
                }
                val baseVoice = if (fallbackPool.isNotEmpty()) {
                    fallbackPool[offsetIdx % fallbackPool.size]
                } else {
                    null
                }
                if (baseVoice != null) {
                    engine.voice = baseVoice
                }
                if (preferredGender == "male") {
                    val targetShift = if (fallbackPitch > 0f && fallbackPitch < 1.0f) {
                        fallbackPitch.coerceIn(0.68f, 0.80f)
                    } else {
                        0.74f
                    }
                    if (allowDspFallback && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                        // Neural voices ignore TextToSpeech.setPitch(); keep synthesis neutral and shift WAV pitch via MediaPlayer PlaybackParams.
                        selectedTtsPitch = 1.0f
                        dspPitch = targetShift
                    } else {
                        selectedTtsPitch = if (fallbackPitch > 0f) fallbackPitch else 0.72f
                    }
                } else {
                    if (baseVoice != null && inferVoiceGender(baseVoice) == "male") {
                        if (allowDspFallback && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                            selectedTtsPitch = 1.0f
                            dspPitch = 1.24f
                        } else {
                            selectedTtsPitch = 1.28f
                        }
                    } else {
                        selectedTtsPitch = if (fallbackPool.size > 1) 1.0f else if (fallbackPitch > 0f) fallbackPitch else task.pitch
                    }
                }
            }
        } else if (distinctActors.isNotEmpty()) {
            engine.voice = distinctActors[variantIndex % distinctActors.size]
        }

        engine.setSpeechRate(task.rate)
        engine.setPitch(selectedTtsPitch)
        return dspPitch
    }

    private fun dispatchDirectFallbackOnMain() {
        val engine = tts
        val task: SpeechTask?
        val ctx = appContext
        synchronized(lock) {
            task = currentTask
        }
        if (engine == null || task == null || ctx == null) {
            finishCurrentTask()
            return
        }
        val effectiveTask = if (activeTaskUsedNetworkVoice && !task.preferOfflineOnly) {
            task.copy(preferOfflineOnly = true)
        } else {
            task
        }
        val (targetLocale, spokenText) = resolveSpeechLocaleAndText(engine, effectiveTask)
        try {
            applyVoiceAndTone(engine, ctx, targetLocale, effectiveTask, allowDspFallback = false)
        } catch (_: Exception) {}
        dispatchDirectSpeak(engine, spokenText)
    }

    private fun dispatchDirectSpeak(engine: TextToSpeech, spokenText: String) {
        val utteranceId = "sb_\${System.currentTimeMillis()}"
        scheduleWatchdog(utteranceId)
        val ctx = appContext
        val (audioStream, audioUsage) = if (ctx != null) resolveAppAudioRouting(ctx) else Pair(AudioManager.STREAM_MUSIC, AudioAttributes.USAGE_MEDIA)

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                engine.setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(audioUsage)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build()
                )
            }
        } catch (_: Exception) {}

        val params = Bundle().apply {
            putInt(TextToSpeech.Engine.KEY_PARAM_STREAM, audioStream)
            putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, 1.0f)
        }
        val res = engine.speak(spokenText, TextToSpeech.QUEUE_FLUSH, params, utteranceId)
        if (res != TextToSpeech.SUCCESS) {
            handleUtteranceError()
        }
    }

    private fun playSynthesizedFileOnMain(wavFile: File, playbackPitch: Float = 1.0f) {
        val ctx = appContext
        if (ctx == null || !wavFile.exists() || wavFile.length() <= 44L) {
            try { wavFile.delete() } catch (_: Exception) {}
            dispatchDirectFallbackOnMain()
            return
        }
        try {
            synchronized(lock) {
                releaseTtsPlayerLocked()
                activeSynthFileForPlayer = wavFile
            }
            val (_, audioUsage) = resolveAppAudioRouting(ctx)
            val player = MediaPlayer().apply {
                setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(audioUsage)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build()
                )
                setDataSource(wavFile.absolutePath)
                setOnCompletionListener {
                    synchronized(lock) {
                        releaseTtsPlayerLocked()
                    }
                    finishCurrentTask()
                }
                setOnErrorListener { _, _, _ ->
                    synchronized(lock) {
                        releaseTtsPlayerLocked()
                    }
                    dispatchDirectFallbackOnMain()
                    true
                }
            }
            scheduleWatchdog("play_\${System.currentTimeMillis()}")
            player.prepare()
            player.setVolume(1.0f, 1.0f)
            if (playbackPitch != 1.0f && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                try {
                    val pp = PlaybackParams()
                    pp.speed = 1.0f
                    pp.pitch = playbackPitch.coerceIn(0.65f, 1.50f)
                    player.playbackParams = pp
                } catch (_: Exception) {}
            }
            val enhancer = attachAppLoudnessBoost(ctx, player.audioSessionId)
            synchronized(lock) {
                ttsMediaPlayer = player
                ttsEnhancer = enhancer
            }
            if (!player.isPlaying) {
                player.start()
            }
        } catch (_: Exception) {
            synchronized(lock) {
                releaseTtsPlayerLocked()
            }
            dispatchDirectFallbackOnMain()
        }
    }

    private fun scheduleWatchdog(utteranceId: String) {
        cancelWatchdog()
        val runnable = Runnable {
            synchronized(lock) {
                cancelSynthTimeout()
                pendingSynthUtteranceId = null
                try { pendingSynthFile?.delete() } catch (_: Exception) {}
                pendingSynthFile = null
                releaseTtsPlayerLocked()
                if (isBusy) {
                    isBusy = false
                    currentTask = null
                }
            }
            processNextOnMain()
        }
        watchdogRunnable = runnable
        mainHandler.postDelayed(runnable, 12000L)
    }

    private fun cancelWatchdog() {
        watchdogRunnable?.let { mainHandler.removeCallbacks(it) }
        watchdogRunnable = null
    }

    private fun finishCurrentTask() {
        synchronized(lock) {
            cancelWatchdog()
            cancelSynthTimeout()
            releaseTtsPlayerLocked()
            currentTask = null
            isBusy = false
        }
        mainHandler.post { processNextOnMain() }
    }

    private fun acquireWakeLock(ctx: Context) {
        try {
            val existing = activeWakeLock
            if (existing != null) {
                existing.acquire(25000L)
                return
            }
            val pm = ctx.getSystemService(Context.POWER_SERVICE) as PowerManager
            val wl = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "\${ctx.packageName}:SoundboxVoiceLock")
            wl.setReferenceCounted(false)
            wl.acquire(25000L)
            activeWakeLock = wl
        } catch (_: Exception) {}
    }

    private fun requestFocus(ctx: Context) {
        try {
            val am = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            val (_, audioUsage) = resolveAppAudioRouting(ctx)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                    .setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(audioUsage)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                            .build()
                    )
                    .build()
                activeFocusRequest = req
                am.requestAudioFocus(req)
            }
        } catch (_: Exception) {}
    }

    private fun boostMusicVolumeTemporarily(ctx: Context) {
        if (!UpiNotificationModule.isAutoMaxVolumeEnabled(ctx)) return
        try {
            val am = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            if (am.isVolumeFixed || am.mode != AudioManager.MODE_NORMAL) return
            val current = am.getStreamVolume(AudioManager.STREAM_MUSIC)
            val max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
            if (current < max) {
                if (savedMusicVolumeForRestore == null) {
                    savedMusicVolumeForRestore = current
                }
                am.setStreamVolume(AudioManager.STREAM_MUSIC, max, 0)
            }
        } catch (_: Exception) {}
    }

    private fun restoreMusicVolumeIfSaved(ctx: Context) {
        val prev = savedMusicVolumeForRestore ?: return
        savedMusicVolumeForRestore = null
        try {
            val am = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            if (!am.isVolumeFixed) {
                am.setStreamVolume(AudioManager.STREAM_MUSIC, prev, 0)
            }
        } catch (_: Exception) {}
    }

    private fun releaseAudioFocusAndWakeLock() {
        appContext?.let { restoreMusicVolumeIfSaved(it) }
        try {
            val ctx = appContext
            if (ctx != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val am = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
                (activeFocusRequest as? AudioFocusRequest)?.let { am.abandonAudioFocusRequest(it) }
            }
        } catch (_: Exception) {}
        try {
            if (activeWakeLock?.isHeld == true) {
                activeWakeLock?.release()
            }
        } catch (_: Exception) {}
    }
}
`;
}

function buildBootReceiverKt(packageName) {
    return `package ${escapeKotlinPackage(packageName)}.soundbox

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        if (intent?.action != Intent.ACTION_BOOT_COMPLETED) return
        val prefs = context.getSharedPreferences(UpiNotificationModule.PREFS_NAME, Context.MODE_PRIVATE)
        val wasActive = prefs.getBoolean(UpiNotificationModule.KEY_SOUNDBOX_ACTIVE, true)
        if (!wasActive) return

        UpiNotificationListenerService.requestRebindIfAllowed(context)

        val businessName = prefs.getString(UpiNotificationModule.KEY_BUSINESS_NAME, "BOL PAISA") ?: "BOL PAISA"
        val serviceIntent = Intent(context, SoundboxForegroundService::class.java).apply {
            putExtra(SoundboxForegroundService.EXTRA_BUSINESS_NAME, businessName)
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(serviceIntent)
            } else {
                context.startService(serviceIntent)
            }
        } catch (_: Exception) {
            // Ignore OS background foreground restrictions on certain ROMs at boot
        }
    }
}
`;
}

function buildForegroundServiceKt(packageName) {
    return `package ${escapeKotlinPackage(packageName)}.soundbox

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

class SoundboxForegroundService : Service() {
    private val mainHandler = Handler(Looper.getMainLooper())
    private val wsLock = Any()
    private val catchUpExecutor = Executors.newSingleThreadExecutor()
    private val pollScheduler: ScheduledExecutorService = Executors.newSingleThreadScheduledExecutor()
    private var pollFuture: ScheduledFuture<*>? = null
    @Volatile
    private var catchUpInFlight: Boolean = false
    @Volatile
    private var lastCatchUpAttemptAtMs: Long = 0L
    private var okHttpClient: OkHttpClient? = null
    private var activeWebSocket: WebSocket? = null
    private var currentWsSignature: String = ""
    private var reconnectAttempt: Int = 0
    private var reconnectRunnable: Runnable? = null
    private var isDestroyed: Boolean = false
    @Volatile
    private var serviceStartedAtMs: Long = System.currentTimeMillis()
    @Volatile
    private var hasOpenedWsOnce: Boolean = false
    @Volatile
    private var serverTimeOffsetMs: Long = 0L
    @Volatile
    private var lastServerFrameAtMs: Long = 0L
    private var networkCallback: ConnectivityManager.NetworkCallback? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            serviceRunning = false
            val prefs = getSharedPreferences(UpiNotificationModule.PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit().putBoolean(UpiNotificationModule.KEY_SOUNDBOX_ACTIVE, false).apply()
            UpiNotificationModule.emitForegroundStopped()
            closeWebSocket("stopped")
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
            return START_NOT_STICKY
        }

        isDestroyed = false
        serviceStartedAtMs = System.currentTimeMillis()
        activeInstance = this

        val businessName = intent?.getStringExtra(EXTRA_BUSINESS_NAME) ?: "BOL PAISA"
        val prefs = getSharedPreferences(UpiNotificationModule.PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .putBoolean(UpiNotificationModule.KEY_SOUNDBOX_ACTIVE, true)
            .putString(UpiNotificationModule.KEY_BUSINESS_NAME, businessName)
            .apply()

        createChannel()
        val notification = buildNotification(businessName, currentWsState == "connected")

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                )
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
        } catch (_: Exception) {
            serviceRunning = false
            updateWsState("error")
            stopSelf()
            return START_NOT_STICKY
        }

        serviceRunning = true
        val cfg = UpiNotificationModule.getBackendConfig(applicationContext)
        if (cfg.role != "cashier") {
            UpiNotificationListenerService.requestRebindIfAllowed(applicationContext)
        }
        SoundboxAudioPlayer.registerVolumeGuard(applicationContext)
        registerNetworkCallbackSafely()
        connectWebSocket(forceReconnect = false)
        ensurePollLoopStarted()
        return START_STICKY
    }

    override fun onDestroy() {
        isDestroyed = true
        serviceRunning = false
        if (activeInstance === this) {
            activeInstance = null
        }
        unregisterNetworkCallbackSafely()
        closeWebSocket("destroyed")
        try { pollFuture?.cancel(true) } catch (_: Exception) {}
        pollFuture = null
        try { pollScheduler.shutdownNow() } catch (_: Exception) {}
        try { catchUpExecutor.shutdownNow() } catch (_: Exception) {}
        SoundboxAudioPlayer.unregisterVolumeGuard(applicationContext)
        super.onDestroy()
    }

    private fun ensurePollLoopStarted() {
        if (isDestroyed) return
        val existing = pollFuture
        if (existing != null && !existing.isCancelled && !existing.isDone) return
        pollFuture = pollScheduler.scheduleWithFixedDelay({
            try {
                if (isDestroyed || !UpiNotificationModule.isSoundboxActive(applicationContext)) {
                    return@scheduleWithFixedDelay
                }
                val now = System.currentTimeMillis()
                val wsConnectedNow = currentWsState == "connected"
                if (wsConnectedNow) {
                    val lastFrame = lastServerFrameAtMs
                    if (lastFrame > 0L && (now - lastFrame) > 55000L) {
                        scheduleReconnectNow(resetBackoff = true)
                    } else if (lastFrame > 0L && (now - lastFrame) > 20000L) {
                        synchronized(wsLock) {
                            try {
                                activeWebSocket?.send("""{"type":"PING"}""")
                            } catch (_: Exception) {}
                        }
                    }
                }
                val intervalMs = if (wsConnectedNow) 10000L else 4000L
                if (now - lastCatchUpAttemptAtMs >= intervalMs) {
                    catchUpMissedPaymentsAsync()
                }
            } catch (_: Exception) {
            }
        }, 4L, 4L, TimeUnit.SECONDS)
    }

    private fun registerNetworkCallbackSafely() {
        if (networkCallback != null) return
        try {
            val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
            val cb = object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) {
                    if (isDestroyed || !UpiNotificationModule.isSoundboxActive(applicationContext)) return
                    if (currentWsState != "connected") {
                        scheduleReconnectNow(resetBackoff = true)
                    }
                    catchUpMissedPaymentsAsync()
                }
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                cm.registerDefaultNetworkCallback(cb)
            } else {
                val req = NetworkRequest.Builder()
                    .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                    .build()
                cm.registerNetworkCallback(req, cb)
            }
            networkCallback = cb
        } catch (_: Exception) {}
    }

    private fun unregisterNetworkCallbackSafely() {
        val cb = networkCallback ?: return
        networkCallback = null
        try {
            val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
            cm.unregisterNetworkCallback(cb)
        } catch (_: Exception) {}
    }

    fun catchUpNow() {
        if (!isDestroyed) {
            catchUpMissedPaymentsAsync()
        }
    }

    fun scheduleReconnectNow(resetBackoff: Boolean = true) {
        if (isDestroyed) return
        mainHandler.post {
            if (resetBackoff) {
                reconnectAttempt = 0
            }
            connectWebSocket(forceReconnect = true)
        }
    }

    private fun getOrCreateClient(): OkHttpClient {
        val existing = okHttpClient
        if (existing != null) return existing
        val created = OkHttpClient.Builder()
            .pingInterval(25, TimeUnit.SECONDS)
            .connectTimeout(40, TimeUnit.SECONDS)
            .readTimeout(0, TimeUnit.MILLISECONDS)
            .retryOnConnectionFailure(true)
            .build()
        okHttpClient = created
        return created
    }

    private fun buildWsUrl(): String? {
        val cfg = UpiNotificationModule.getBackendConfig(applicationContext)
        val cleanBase = cfg.backendUrl.trim().trimEnd('/')
        val cleanMerchant = cfg.merchantId.trim()
        if (cleanBase.isBlank() || cleanMerchant.isBlank() || cleanMerchant.startsWith("local_")) return null
        val wsBase = when {
            cleanBase.startsWith("https://", ignoreCase = true) ->
                "wss://" + cleanBase.substring(8)
            cleanBase.startsWith("http://", ignoreCase = true) ->
                "ws://" + cleanBase.substring(7)
            else -> return null
        }
        val builder = Uri.parse("\${wsBase}/ws").buildUpon()
            .appendQueryParameter("merchantId", cleanMerchant)
            .appendQueryParameter("deviceName", cfg.deviceName.ifBlank { "Counter Android" })
            .appendQueryParameter("role", cfg.role.ifBlank { "owner" })
        if (cfg.deviceId.isNotBlank()) {
            builder.appendQueryParameter("deviceId", cfg.deviceId)
        }
        if (cfg.authToken.isNotBlank()) {
            builder.appendQueryParameter("token", cfg.authToken)
        }
        return builder.build().toString()
    }

    private fun connectWebSocket(forceReconnect: Boolean) {
        synchronized(wsLock) {
            if (isDestroyed || !UpiNotificationModule.isSoundboxActive(applicationContext)) {
                closeWebSocketLocked("inactive")
                return
            }
            val wsUrl = buildWsUrl()
            if (wsUrl == null) {
                closeWebSocketLocked("no_url")
                updateWsState("disconnected")
                return
            }
            if (!forceReconnect && currentWsSignature == wsUrl && activeWebSocket != null) {
                return
            }

            cancelReconnectLocked()
            closeWebSocketLocked("reconnecting")
            currentWsSignature = wsUrl
            updateWsState("connecting")

            val request = Request.Builder().url(wsUrl).build()
            val socket = getOrCreateClient().newWebSocket(request, object : WebSocketListener() {
                override fun onOpen(webSocket: WebSocket, response: Response) {
                    synchronized(wsLock) {
                        if (webSocket !== activeWebSocket) return
                        reconnectAttempt = 0
                        hasOpenedWsOnce = true
                    }
                    lastServerFrameAtMs = System.currentTimeMillis()
                    updateWsState("connected")
                    refreshNotificationStatus(connected = true)
                    syncMultiSubscriptionsIfConnected(webSocket)
                    catchUpExecutor.execute {
                        UpiNotificationModule.uploadFcmTokenIfNeededSync(applicationContext)
                    }
                    catchUpMissedPaymentsAsync()
                }

                override fun onMessage(webSocket: WebSocket, text: String) {
                    synchronized(wsLock) {
                        if (webSocket !== activeWebSocket) return
                    }
                    lastServerFrameAtMs = System.currentTimeMillis()
                    handleIncomingWsMessage(text)
                }

                override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                    webSocket.close(1000, null)
                }

                override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                    synchronized(wsLock) {
                        if (webSocket !== activeWebSocket) return
                        activeWebSocket = null
                        currentWsSignature = ""
                    }
                    updateWsState("disconnected")
                    refreshNotificationStatus(connected = false)
                    if (code == 4401) {
                        val cfg = UpiNotificationModule.getBackendConfig(applicationContext)
                        if (cfg.role == "cashier" && cfg.authToken.isNotBlank()) {
                            catchUpExecutor.execute {
                                val nextMerchantId = UpiNotificationModule.refreshCashierAssignmentSync(applicationContext)
                                if (nextMerchantId.isNotBlank()) {
                                    scheduleReconnectNow(resetBackoff = true)
                                }
                            }
                        }
                        return
                    }
                    if (code != 1000 && code != 4403) {
                        scheduleBackoffReconnect()
                    }
                }

                override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                    synchronized(wsLock) {
                        if (webSocket !== activeWebSocket) return
                        activeWebSocket = null
                        currentWsSignature = ""
                    }
                    updateWsState("error")
                    refreshNotificationStatus(connected = false)
                    scheduleBackoffReconnect()
                }
            })
            activeWebSocket = socket
        }
    }

    private fun closeWebSocket(reason: String) {
        synchronized(wsLock) {
            closeWebSocketLocked(reason)
            updateWsState("disconnected")
        }
    }

    private fun closeWebSocketLocked(reason: String) {
        cancelReconnectLocked()
        try {
            activeWebSocket?.close(1000, reason)
        } catch (_: Exception) {}
        activeWebSocket = null
        currentWsSignature = ""
    }

    private fun cancelReconnectLocked() {
        reconnectRunnable?.let { mainHandler.removeCallbacks(it) }
        reconnectRunnable = null
    }

    private fun scheduleBackoffReconnect() {
        synchronized(wsLock) {
            if (isDestroyed || !UpiNotificationModule.isSoundboxActive(applicationContext)) return
            cancelReconnectLocked()
            reconnectAttempt += 1
            val delayMs = minOf(15000L, (1500.0 * Math.pow(1.5, reconnectAttempt.toDouble())).toLong())
            val runnable = Runnable {
                connectWebSocket(forceReconnect = true)
            }
            reconnectRunnable = runnable
            mainHandler.postDelayed(runnable, delayMs)
        }
    }

    private fun updateWsState(state: String) {
        wsConnected = state == "connected"
        currentWsState = state
        UpiNotificationModule.emitWsStateChanged(state)
    }

    private fun refreshNotificationStatus(connected: Boolean) {
        try {
            val prefs = getSharedPreferences(UpiNotificationModule.PREFS_NAME, Context.MODE_PRIVATE)
            val businessName = prefs.getString(UpiNotificationModule.KEY_BUSINESS_NAME, "BOL PAISA") ?: "BOL PAISA"
            val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            manager.notify(NOTIFICATION_ID, buildNotification(businessName, connected))
        } catch (_: Exception) {}
    }

    private fun parseIsoTimestampMs(raw: String): Long {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return 0L
        val formats = arrayOf(
            "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",
            "yyyy-MM-dd'T'HH:mm:ss'Z'"
        )
        for (pattern in formats) {
            try {
                val sdf = SimpleDateFormat(pattern, Locale.US)
                sdf.timeZone = TimeZone.getTimeZone("UTC")
                val parsed = sdf.parse(trimmed)
                if (parsed != null) return parsed.time
            } catch (_: Exception) {}
        }
        return 0L
    }

    fun syncMultiSubscriptionsOnMain() {
        mainHandler.post {
            synchronized(wsLock) {
                syncMultiSubscriptionsIfConnected(activeWebSocket)
            }
        }
    }

    private fun syncMultiSubscriptionsIfConnected(webSocket: WebSocket?) {
        val socket = webSocket ?: return
        val cfg = UpiNotificationModule.getBackendConfig(applicationContext)
        if (cfg.role != "owner") return
        val activeMerchant = cfg.merchantId.trim()
        val roster = UpiNotificationModule.getQrRoster(applicationContext)
        val channels = JSONArray()
        val seen = HashSet<String>()
        for (entry in roster) {
            val mId = entry.merchantId.trim()
            if (mId.isBlank() || mId.startsWith("local_") || mId == activeMerchant) continue
            if (entry.authToken.isBlank() || !seen.add(mId)) continue
            channels.put(
                JSONObject().apply {
                    put("merchantId", mId)
                    put("token", entry.authToken)
                }
            )
        }
        if (channels.length() == 0) return
        val frame = JSONObject().apply {
            put("type", "SUBSCRIBE_MULTI")
            put("channels", channels)
        }
        try {
            socket.send(frame.toString())
        } catch (_: Exception) {}
    }

    private fun catchUpMissedPaymentsAsync() {
        val cfg = UpiNotificationModule.getBackendConfig(applicationContext)
        val cleanBase = cfg.backendUrl.trim().trimEnd('/')
        val cleanMerchant = cfg.merchantId.trim()
        if (cleanBase.isBlank() || cleanMerchant.isBlank() || cleanMerchant.startsWith("local_")) return
        if (!UpiNotificationModule.isSoundboxActive(applicationContext)) return
        if (catchUpInFlight) return

        val targets = LinkedHashMap<String, String>()
        targets[cleanMerchant] = cfg.authToken
        if (cfg.role == "owner") {
            for (entry in UpiNotificationModule.getQrRoster(applicationContext)) {
                val mId = entry.merchantId.trim()
                if (mId.isNotBlank() && !mId.startsWith("local_") && entry.authToken.isNotBlank() && !targets.containsKey(mId)) {
                    targets[mId] = entry.authToken
                }
            }
        }

        catchUpInFlight = true
        lastCatchUpAttemptAtMs = System.currentTimeMillis()
        catchUpExecutor.execute {
            try {
                UpiNotificationModule.uploadFcmTokenIfNeededSync(applicationContext)
                for ((targetMerchantId, targetToken) in targets.entries) {
                    var conn: HttpURLConnection? = null
                    try {
                        val url = URL("\${cleanBase}/api/transactions?merchantId=\${Uri.encode(targetMerchantId)}&limit=10")
                        conn = (url.openConnection() as HttpURLConnection).apply {
                            requestMethod = "GET"
                            connectTimeout = 20000
                            readTimeout = 20000
                            if (targetToken.isNotBlank()) {
                                setRequestProperty("Authorization", "Bearer " + targetToken)
                            }
                        }
                        val statusCode = conn.responseCode
                        val headerDateMs = conn.getHeaderFieldDate("Date", 0L)
                        if (headerDateMs > 0L) {
                            serverTimeOffsetMs = headerDateMs - System.currentTimeMillis()
                        }
                        if (cfg.role == "cashier" && (statusCode == 401 || statusCode == 403)) {
                            val nextMerchantId = UpiNotificationModule.refreshCashierAssignmentSync(applicationContext)
                            if (nextMerchantId.isNotBlank() && nextMerchantId != targetMerchantId) {
                                scheduleReconnectNow(resetBackoff = true)
                            }
                            break
                        }
                        if (statusCode !in 200..299) continue
                        val body = BufferedReader(InputStreamReader(conn.inputStream, Charsets.UTF_8)).use { it.readText() }
                        val root = JSONObject(body)
                        val list = root.optJSONArray("transactions") ?: continue
                        val nowMs = System.currentTimeMillis()
                        val effectiveNowMs = nowMs + serverTimeOffsetMs
                        val effectiveStartMs = serviceStartedAtMs + serverTimeOffsetMs
                        val minTimeMs = maxOf(effectiveStartMs - 90000L, effectiveNowMs - 300000L)
                        val maxTimeMs = effectiveNowMs + 300000L

                        for (i in (list.length() - 1) downTo 0) {
                            val tx = list.optJSONObject(i) ?: continue
                            val createdMs = parseIsoTimestampMs(tx.optString("createdAt", ""))
                            if (createdMs in minTimeMs..maxTimeMs) {
                                val syntheticFrame = JSONObject().apply {
                                    put("type", "PAYMENT_RECEIVED")
                                    put("transaction", tx)
                                }
                                handleIncomingWsMessage(syntheticFrame.toString())
                            }
                        }
                    } catch (_: Exception) {
                    } finally {
                        conn?.disconnect()
                    }
                }
            } finally {
                catchUpInFlight = false
            }
        }
    }

    private fun handleIncomingWsMessage(rawText: String) {
        try {
            val msg = JSONObject(rawText)
            when (msg.optString("type")) {
                "CONNECTED", "PONG" -> {
                    val serverTimeStr = msg.optString("serverTime", "")
                    val serverMs = parseIsoTimestampMs(serverTimeStr)
                    if (serverMs > 0L) {
                        serverTimeOffsetMs = serverMs - System.currentTimeMillis()
                    }
                }
                "PAYMENT_RECEIVED" -> {
                    val tx = msg.optJSONObject("transaction") ?: return
                    val txMerchantId = tx.optString("merchantId", "").trim()
                    val currentCfg = UpiNotificationModule.getBackendConfig(applicationContext)
                    if (currentCfg.role == "cashier" && txMerchantId.isNotEmpty() && currentCfg.merchantId.isNotBlank() && txMerchantId != currentCfg.merchantId.trim()) {
                        return
                    }
                    val amount = tx.optDouble("amount", 0.0)
                    if (!amount.isFinite() || amount <= 0.0) return
                    val txId = tx.optString("id", "").trim()
                    val appName = tx.optString("appName", "UPI").ifBlank { "UPI" }
                    val payerName = tx.optString("payerName", "Customer").ifBlank { "Customer" }
                    val utr = tx.optString("utr", "").trim()
                    val isNewLocally = UpiNotificationListenerService.markRemoteCreditIfNew(
                        context = applicationContext,
                        txId = txId,
                        utr = utr,
                        amount = amount,
                        appName = appName,
                        payerName = payerName
                    )
                    val soundboxActive = UpiNotificationModule.isSoundboxActive(applicationContext)
                    val audioPrefs = UpiNotificationModule.getAudioPrefs(applicationContext)

                    if (isNewLocally) {
                        if (soundboxActive) {
                            val localizedSpeech = VoiceTemplates.buildAnnouncement(
                                amount = amount,
                                appName = appName,
                                langTag = audioPrefs.langTag,
                                payerName = payerName,
                                announceAppName = audioPrefs.announceAppName,
                                announcePayerName = audioPrefs.announcePayerName
                            )
                            val englishFallback = VoiceTemplates.buildAnnouncement(
                                amount = amount,
                                appName = appName,
                                langTag = "en-IN",
                                payerName = payerName,
                                announceAppName = audioPrefs.announceAppName,
                                announcePayerName = audioPrefs.announcePayerName
                            )
                            SoundboxAudioPlayer.speak(
                                context = applicationContext,
                                text = localizedSpeech,
                                fallbackEnglishText = englishFallback,
                                langTag = audioPrefs.langTag,
                                rate = audioPrefs.rate,
                                pitch = audioPrefs.pitch,
                                playChime = audioPrefs.playChime
                            )
                        }
                        UpiNotificationListenerService.appendDiagnosticLog(
                            context = applicationContext,
                            pkg = "cloud.sync",
                            preview = "₹\$amount via \$appName from \$payerName",
                            outcome = if (soundboxActive) "Cloud synced & spoken ₹\$amount (\$appName)" else "Cloud synced muted ₹\$amount"
                        )
                    }

                    val alreadyHandledAudio = !isNewLocally || soundboxActive
                    if (UpiNotificationModule.hasActiveBridge()) {
                        UpiNotificationModule.emitRemotePayment(
                            txJson = tx.toString(),
                            alreadyAnnounced = alreadyHandledAudio
                        )
                    } else if (isNewLocally) {
                        val prefs = getSharedPreferences(
                            UpiNotificationListenerService.PREFS_NAME,
                            Context.MODE_PRIVATE
                        )
                        val existingRaw = prefs.getString(UpiNotificationListenerService.KEY_PENDING_TX, "[]") ?: "[]"
                        val arr = try { JSONArray(existingRaw) } catch (_: Exception) { JSONArray() }
                        arr.put(JSONObject().apply {
                            put("amount", amount)
                            put("payerName", payerName)
                            put("payerVpa", tx.optString("payerVpa", ""))
                            put("appName", appName)
                            put("utr", utr)
                            if (txMerchantId.isNotEmpty()) {
                                put("merchantId", txMerchantId)
                            }
                            if (tx.optString("branchNote", "").isNotBlank()) {
                                put("branchNote", tx.optString("branchNote", "").trim())
                            }
                            put("rawText", tx.optString("rawText", "Cloud synced payment ₹\$amount"))
                            put("source", tx.optString("source", "cloud-sync"))
                            put("createdAt", System.currentTimeMillis())
                        })
                        prefs.edit().putString(UpiNotificationListenerService.KEY_PENDING_TX, arr.toString()).apply()
                    }
                }
                "DEVICE_PRESENCE" -> {
                    val devices = msg.optJSONArray("devices") ?: return
                    UpiNotificationModule.emitDevicePresence(devices.toString())
                }
                "DEVICE_REVOKED" -> {
                    UpiNotificationModule.emitDeviceRevoked()
                }
                "DEVICE_ASSIGNED_QR" -> {
                    val m = msg.optJSONObject("merchant")
                    val nextMerchantId = m?.optString("merchantId", "")?.trim().orEmpty()
                    val nextToken = msg.optString("token", "").trim()
                    val nextBranch = m?.optString("branchNote", "")?.trim().orEmpty()
                    val nextBusiness = m?.optString("businessName", "")?.trim().orEmpty()
                    if (nextMerchantId.isNotEmpty()) {
                        val prevCfg = UpiNotificationModule.getBackendConfig(applicationContext)
                        UpiNotificationModule.applyAssignedMerchantConfig(
                            context = applicationContext,
                            merchantId = nextMerchantId,
                            authToken = nextToken,
                            branchNote = nextBranch,
                            businessName = nextBusiness
                        )
                        UpiNotificationModule.emitDeviceAssignedQr(rawText)
                        if (prevCfg.merchantId.trim() != nextMerchantId || (nextToken.isNotEmpty() && prevCfg.authToken.trim() != nextToken)) {
                            scheduleReconnectNow(resetBackoff = true)
                        }
                    }
                }
                "DEVICE_SETTINGS_UPDATED" -> {
                    UpiNotificationModule.emitDeviceSettingsUpdated(rawText)
                }
            }
        } catch (_: Exception) {}
    }

    private fun createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Soundbox Active Listener",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Keeps UPI payment voice alerts & multi-device sync active in the background"
                setShowBadge(false)
            }
            manager.createNotificationChannel(channel)
        }
    }

    private fun buildNotification(businessName: String, cloudConnected: Boolean = false): Notification {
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

        val smallIconRes = resources.getIdentifier("ic_soundbox_notification", "drawable", packageName)
            .takeIf { it != 0 } ?: android.R.drawable.ic_lock_silent_mode_off

        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }

        val statusLine = if (cloudConnected) {
            "Cloud Multi-Device Live • Listening for QR payments"
        } else {
            "Listening for incoming UPI QR payments"
        }

        return builder
            .setContentTitle("\$businessName • BOL PAISA Active")
            .setContentText(statusLine)
            .setSmallIcon(smallIconRes)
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

        @Volatile
        var wsConnected: Boolean = false

        @Volatile
        var serviceRunning: Boolean = false

        @Volatile
        var currentWsState: String = "disconnected"

        @Volatile
        private var activeInstance: SoundboxForegroundService? = null

        fun reconnectIfRunning(context: Context) {
            activeInstance?.scheduleReconnectNow(resetBackoff = true)
        }

        fun pokeSyncIfRunning(context: Context) {
            val inst = activeInstance ?: return
            if (currentWsState != "connected") {
                inst.scheduleReconnectNow(resetBackoff = true)
            } else {
                inst.catchUpNow()
            }
        }

        fun syncMultiSubscriptionsIfRunning(context: Context) {
            activeInstance?.syncMultiSubscriptionsOnMain()
        }
    }
}
`;
}

function buildListenerServiceKt(packageName) {
    return `package ${escapeKotlinPackage(packageName)}.soundbox

import android.app.Notification
import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.json.JSONArray
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

class UpiNotificationListenerService : NotificationListenerService() {

    override fun onListenerConnected() {
        super.onListenerConnected()
        listenerConnected = true
    }

    override fun onListenerDisconnected() {
        listenerConnected = false
        super.onListenerDisconnected()
        requestRebindIfAllowed(applicationContext)
    }

    override fun onDestroy() {
        listenerConnected = false
        super.onDestroy()
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn == null) return
        val pkg = sbn.packageName ?: return
        if (pkg == applicationContext.packageName) return

        val notification = sbn.notification ?: return
        if ((notification.flags and Notification.FLAG_GROUP_SUMMARY) != 0) return
        if ((notification.flags and Notification.FLAG_ONGOING_EVENT) != 0) return

        val category = notification.category
        if (category != null && IGNORED_NOTIFICATION_CATEGORIES.contains(category)) return

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channelId = notification.channelId?.lowercase(Locale.ROOT).orEmpty()
            if (channelId.isNotEmpty() && PROMO_CHANNEL_REGEX.containsMatchIn(channelId)) {
                return
            }
        }

        val watched = UpiNotificationModule.getWatchedPackages(applicationContext)
        val explicitlyWatched = UpiNotificationModule.isPackageAllowedForAlerts(applicationContext, pkg)
        val universalListen = UpiNotificationModule.isUniversalListenAllApps(applicationContext)
        if (!universalListen) {
            if (!explicitlyWatched) return
        } else if (!watched.contains(pkg) && IGNORED_NON_PAYMENT_PACKAGES.contains(pkg.lowercase(Locale.ROOT))) {
            return
        }

        val extras = notification.extras ?: return
        val titleBig = extras.getCharSequence(Notification.EXTRA_TITLE_BIG)?.toString()?.trim().orEmpty()
        val titleBasic = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()
        val title = titleBig.ifEmpty { titleBasic }

        val isSmsSource = UpiNotificationModule.isSmsSourcePackage(context = applicationContext, pkg = pkg)
        val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()?.trim().orEmpty()
        val plainText = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim().orEmpty()
        val subText = extras.getCharSequence(Notification.EXTRA_SUB_TEXT)?.toString()?.trim().orEmpty()
        val summaryText = extras.getCharSequence(Notification.EXTRA_SUMMARY_TEXT)?.toString()?.trim().orEmpty()
        val rawTextLines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)
            ?.mapNotNull { it?.toString()?.trim()?.takeIf { s -> s.isNotEmpty() } }
            .orEmpty()
        val latestMsgLine = extractLatestMessagingStyleLine(extras)
        val ticker = notification.tickerText?.toString()?.trim().orEmpty()

        val body = if (isSmsSource) {
            // For SMS apps, isolate the newest single incoming SMS rather than concatenating historical thread lines
            val primarySms = bigText
                .ifEmpty { latestMsgLine }
                .ifEmpty { plainText }
                .ifEmpty { rawTextLines.lastOrNull().orEmpty() }
                .ifEmpty { if (ticker != title) ticker else "" }
            primarySms.ifEmpty { listOf(subText, summaryText).filter { it.isNotEmpty() }.joinToString(" ") }.trim()
        } else {
            val lines = rawTextLines.joinToString(" | ")
            val bodyParts = linkedSetOf<String>()
            if (bigText.isNotEmpty()) bodyParts.add(bigText)
            if (plainText.isNotEmpty()) bodyParts.add(plainText)
            if (lines.isNotEmpty()) bodyParts.add(lines)
            if (latestMsgLine.isNotEmpty()) bodyParts.add(latestMsgLine)
            if (subText.isNotEmpty()) bodyParts.add(subText)
            if (summaryText.isNotEmpty()) bodyParts.add(summaryText)
            if (ticker.isNotEmpty() && ticker != title) bodyParts.add(ticker)
            bodyParts.joinToString(" ").trim()
        }
        if (title.isBlank() && body.isBlank()) return

        if (!markOsNotificationKeyIfNew(sbn.key ?: pkg, title, body)) {
            return
        }

        processIncomingCreditSignal(
            context = applicationContext,
            pkg = pkg,
            title = title,
            body = body
        )
    }

    @Suppress("DEPRECATION")
    private fun extractLatestMessagingStyleLine(extras: Bundle): String {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return ""
        return try {
            val parcelables = extras.getParcelableArray(Notification.EXTRA_MESSAGES) ?: return ""
            val messages = parcelables.mapNotNull { item ->
                val b = item as? Bundle ?: return@mapNotNull null
                val sender = b.getCharSequence("sender")?.toString()?.trim().orEmpty()
                val text = b.getCharSequence("text")?.toString()?.trim().orEmpty()
                when {
                    sender.isNotEmpty() && text.isNotEmpty() -> "$sender: $text"
                    text.isNotEmpty() -> text
                    else -> null
                }
            }
            messages.lastOrNull().orEmpty()
        } catch (_: Exception) {
            ""
        }
    }

    companion object {
        const val PREFS_NAME = "soundbox_native_prefs"
        const val KEY_PENDING_TX = "pending_tx_json"
        const val KEY_SEEN_UTRS = "seen_utrs"
        const val KEY_RECENT_SIGNALS = "recent_signals_json"
        const val KEY_DIAGNOSTIC_LOG = "diagnostic_log_json"
        const val KEY_SENSITIVE_REDACTED = "sensitive_redacted_seen"

        @Volatile
        var listenerConnected: Boolean = false

        private data class PendingSmsTask(
            val id: String,
            val cents: Long,
            val utr: String,
            val hasExplicitUtr: Boolean,
            val appName: String,
            var cancelled: Boolean = false,
            var future: ScheduledFuture<*>? = null
        )

        private val networkExecutor = Executors.newFixedThreadPool(3)
        private val smsScheduler = Executors.newSingleThreadScheduledExecutor()
        private val pendingSmsTasks = mutableListOf<PendingSmsTask>()
        private var smsCoalesceWakeLock: PowerManager.WakeLock? = null
        private val recentOsKeys = ConcurrentHashMap<String, Long>()
        private val dedupLock = Any()

        private fun acquireSmsWakeLockLocked(context: Context) {
            try {
                if (smsCoalesceWakeLock == null) {
                    val pm = context.applicationContext.getSystemService(Context.POWER_SERVICE) as? PowerManager
                    smsCoalesceWakeLock = pm?.newWakeLock(
                        PowerManager.PARTIAL_WAKE_LOCK,
                        "soundbox:SmsCoalesceLock"
                    )?.apply {
                        setReferenceCounted(false)
                    }
                }
                smsCoalesceWakeLock?.acquire(8000L)
            } catch (_: Exception) {}
        }

        private fun releaseSmsWakeLockLocked() {
            try {
                if (pendingSmsTasks.isEmpty() && smsCoalesceWakeLock?.isHeld == true) {
                    smsCoalesceWakeLock?.release()
                }
            } catch (_: Exception) {}
        }
        private const val SMS_COALESCE_DELAY_MS = 5000L
        private const val SMS_COMPANION_WINDOW_MS = 90000L
        private const val SAME_CHANNEL_WINDOW_MS = 45000L
        private const val SIGNAL_RETENTION_MS = 150000L
        private val CANONICAL_NPCI_UTR_REGEX = Regex("""^\\d{12}$""")

        private val IGNORED_NOTIFICATION_CATEGORIES = setOf(
            Notification.CATEGORY_PROMO,
            Notification.CATEGORY_RECOMMENDATION,
            Notification.CATEGORY_SOCIAL,
            Notification.CATEGORY_REMINDER,
            Notification.CATEGORY_EVENT,
            Notification.CATEGORY_PROGRESS,
            Notification.CATEGORY_ALARM,
            Notification.CATEGORY_CALL,
            Notification.CATEGORY_TRANSPORT,
            "navigation",
            "stopwatch",
            "workout"
        )

        private val PROMO_CHANNEL_REGEX = Regex(
            """(?:^|[_\\-.\\s])(promo|promos|promotion|promotions|promotional|marketing|offer|offers|campaign|campaigns|advert|ads|banner|engagement|digest|newsletter|recommend|recommendations|cashback|reward|rewards|scratch|referral|deals|loan|loans|insurance|wealth|mutual|gold)(?:$|[_\\-.\\s])""",
            RegexOption.IGNORE_CASE
        )

        private val IGNORED_NON_PAYMENT_PACKAGES = setOf(
            "com.android.chrome",
            "com.chrome.beta",
            "com.chrome.dev",
            "com.sec.android.app.sbrowser",
            "org.mozilla.firefox",
            "com.brave.browser",
            "com.opera.browser",
            "com.opera.mini.native",
            "com.microsoft.emmx",
            "com.ucmobile.intl",
            "com.duckduckgo.mobile.android",
            "com.kiwibrowser.browser",
            "com.vivaldi.browser",
            "com.instagram.android",
            "com.facebook.katana",
            "com.facebook.orca",
            "com.facebook.lite",
            "com.snapchat.android",
            "com.twitter.android",
            "com.google.android.youtube",
            "com.google.android.apps.youtube.music",
            "com.spotify.music",
            "com.zhiliaoapp.musically",
            "com.ss.android.ugc.trill",
            "in.swiggy.android",
            "com.application.zomato",
            "com.grofers.customerapp",
            "com.zeptonow.app",
            "com.meesho.supply",
            "com.myntra.android",
            "com.nykaa.app",
            "com.tul.tatacliq",
            "com.ril.ajio",
            "com.bigbasket.mobileapp",
            "in.mohalla.sharechat",
            "com.netflix.mediaclient",
            "in.startv.hotstar",
            "com.android.vending",
            "com.google.android.googlequicksearchbox",
            "com.google.android.gm"
        )

        private fun markOsNotificationKeyIfNew(key: String, title: String, body: String): Boolean {
            val now = System.currentTimeMillis()
            val sig = "\$key|\${title.trim()}|\${body.trim()}".hashCode().toString() + ":\${body.length}"
            synchronized(dedupLock) {
                val prev = recentOsKeys[sig]
                if (prev != null && (now - prev) < 60000L) {
                    return false
                }
                recentOsKeys[sig] = now
                if (recentOsKeys.size > 120) {
                    val cutoff = now - 90000L
                    recentOsKeys.entries.removeIf { it.value < cutoff }
                }
                return true
            }
        }

        private fun resolveInstalledAppLabel(context: Context, pkg: String): String {
            val cleanPkg = pkg.trim()
            if (cleanPkg.isEmpty() || cleanPkg == "sms.bank" || cleanPkg == "android" || cleanPkg == "com.android.systemui") {
                return ""
            }
            return try {
                val pm = context.packageManager
                val appInfo = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    pm.getApplicationInfo(cleanPkg, PackageManager.ApplicationInfoFlags.of(0))
                } else {
                    @Suppress("DEPRECATION")
                    pm.getApplicationInfo(cleanPkg, 0)
                }
                pm.getApplicationLabel(appInfo)?.toString()?.trim().orEmpty()
            } catch (_: Exception) {
                ""
            }
        }

        fun processIncomingCreditSignal(
            context: Context,
            pkg: String,
            title: String,
            body: String
        ) {
            val backendCfg = UpiNotificationModule.getBackendConfig(context)
            if (backendCfg.role == "cashier") {
                return
            }

            if (!UpiNotificationModule.isPackageAllowedForAlerts(context, pkg)) {
                appendDiagnosticLog(
                    context = context,
                    pkg = pkg,
                    preview = listOf(title, body).filter { it.isNotBlank() }.joinToString(" - ").take(140),
                    outcome = "Ignored: App not selected in Manage Payment Apps"
                )
                return
            }

            val installedAppLabel = resolveInstalledAppLabel(context, pkg)
            val isSmsSource = UpiNotificationModule.isSmsSourcePackage(context, pkg)
            val outcome = UpiTextParser.inspectCredit(pkg, title, body, installedAppLabel, isSmsHint = isSmsSource)
            if (outcome.isSensitiveRedacted) {
                context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                    .edit().putBoolean(KEY_SENSITIVE_REDACTED, true).apply()
            }

            val parsed = outcome.payment
            if (parsed == null) {
                appendDiagnosticLog(
                    context = context,
                    pkg = pkg,
                    preview = listOf(title, body).filter { it.isNotBlank() }.joinToString(" - ").take(140),
                    outcome = "Ignored: \${outcome.rejectionReason ?: "Not a credit alert"}"
                )
                return
            }

            if (!isSmsSource) {
                // Platform UPI notification takes priority: cancel any matching Bank SMS waiting in coalesce window.
                val supersededSms = cancelPendingSmsMatches(
                    cents = Math.round(parsed.amount * 100.0),
                    utr = parsed.utr,
                    hasExplicitUtr = parsed.hasExplicitUtr
                )
                for (skippedApp in supersededSms) {
                    appendDiagnosticLog(
                        context = context,
                        pkg = "sms.superseded",
                        preview = "₹\${parsed.amount} (\${skippedApp})",
                        outcome = "Skipped Bank SMS — prioritized \${parsed.appName} platform notification"
                    )
                }
                dispatchAcceptedPayment(
                    context = context,
                    pkg = pkg,
                    title = title,
                    body = body,
                    installedAppLabel = installedAppLabel,
                    parsed = parsed,
                    isSmsSource = false
                )
                return
            }

            // SMS arrived: if platform notification already claimed this payment, skip immediately.
            if (isAlreadyClaimedLocked(context, parsed)) {
                appendDiagnosticLog(
                    context = context,
                    pkg = pkg,
                    preview = parsed.rawText.take(140),
                    outcome = "Duplicate SMS skipped (\${parsed.utr})"
                )
                return
            }

            if (!UpiNotificationModule.shouldCoalesceSmsForPlatformApps(context)) {
                dispatchAcceptedPayment(
                    context = context,
                    pkg = pkg,
                    title = title,
                    body = body,
                    installedAppLabel = installedAppLabel,
                    parsed = parsed,
                    isSmsSource = true
                )
                return
            }

            val appContext = context.applicationContext
            val amountCents = Math.round(parsed.amount * 100.0)
            var duplicatePending = false
            synchronized(dedupLock) {
                duplicatePending = pendingSmsTasks.any {
                    matchesSignal(
                        it.cents,
                        it.utr,
                        it.hasExplicitUtr,
                        aIsSms = true,
                        amountCents,
                        parsed.utr,
                        parsed.hasExplicitUtr,
                        bIsSms = true
                    )
                }
                if (!duplicatePending) {
                    val task = PendingSmsTask(
                        id = System.nanoTime().toString() + ":" + pendingSmsTasks.size,
                        cents = amountCents,
                        utr = parsed.utr,
                        hasExplicitUtr = parsed.hasExplicitUtr,
                        appName = parsed.appName
                    )
                    pendingSmsTasks.add(task)
                    acquireSmsWakeLockLocked(appContext)
                    task.future = smsScheduler.schedule({
                        try {
                            val shouldRun = synchronized(dedupLock) {
                                val removed = pendingSmsTasks.remove(task)
                                removed && !task.cancelled
                            }
                            if (shouldRun) {
                                if (isAlreadyClaimedLocked(appContext, parsed)) {
                                    appendDiagnosticLog(
                                        context = appContext,
                                        pkg = "sms.superseded",
                                        preview = "₹\${parsed.amount} (\${parsed.appName})",
                                        outcome = "Skipped delayed Bank SMS — already handled by app notification"
                                    )
                                } else {
                                    dispatchAcceptedPayment(
                                        context = appContext,
                                        pkg = pkg,
                                        title = title,
                                        body = body,
                                        installedAppLabel = installedAppLabel,
                                        parsed = parsed,
                                        isSmsSource = true
                                    )
                                }
                            }
                        } finally {
                            synchronized(dedupLock) {
                                releaseSmsWakeLockLocked()
                            }
                        }
                    }, SMS_COALESCE_DELAY_MS, TimeUnit.MILLISECONDS)
                }
            }
            if (duplicatePending) {
                appendDiagnosticLog(
                    context = context,
                    pkg = pkg,
                    preview = parsed.rawText.take(140),
                    outcome = "Duplicate pending SMS skipped (\${parsed.utr})"
                )
            }
        }

        private fun isCanonicalNpciUtr(utr: String): Boolean {
            return CANONICAL_NPCI_UTR_REGEX.matches(utr.trim())
        }

        private fun areDistinctExplicitPaymentsByUtr(
            aUtr: String,
            aHasExp: Boolean,
            aIsSms: Boolean,
            bUtr: String,
            bHasExp: Boolean,
            bIsSms: Boolean
        ): Boolean {
            if (!aHasExp || !bHasExp || aUtr.isEmpty() || bUtr.isEmpty() || aUtr == bUtr) {
                return false
            }
            if (aIsSms == bIsSms) {
                return true
            }
            return isCanonicalNpciUtr(aUtr) && isCanonicalNpciUtr(bUtr)
        }

        private fun matchesSignal(
            aCents: Long,
            aUtr: String,
            aHasExp: Boolean,
            aIsSms: Boolean,
            bCents: Long,
            bUtr: String,
            bHasExp: Boolean,
            bIsSms: Boolean
        ): Boolean {
            if (aUtr.isNotEmpty() && bUtr.isNotEmpty() && aUtr == bUtr) return true
            if (aCents != bCents) return false
            if (areDistinctExplicitPaymentsByUtr(aUtr, aHasExp, aIsSms, bUtr, bHasExp, bIsSms)) {
                return false
            }
            return true
        }

        private fun cancelPendingSmsMatches(
            cents: Long,
            utr: String,
            hasExplicitUtr: Boolean
        ): List<String> {
            val cancelledApps = mutableListOf<String>()
            synchronized(dedupLock) {
                val iter = pendingSmsTasks.iterator()
                while (iter.hasNext()) {
                    val task = iter.next()
                    if (matchesSignal(task.cents, task.utr, task.hasExplicitUtr, true, cents, utr, hasExplicitUtr, false)) {
                        task.cancelled = true
                        task.future?.cancel(false)
                        cancelledApps.add(task.appName)
                        iter.remove()
                    }
                }
                releaseSmsWakeLockLocked()
            }
            return cancelledApps
        }

        private val RECEIVER_PACKAGE_PROVIDER_BUCKETS = mapOf(
            "com.phonepe.app.business" to "phonepe",
            "com.phonepe.app" to "phonepe",
            "com.paytm.business" to "paytm",
            "net.one97.paytm" to "paytm",
            "com.google.android.apps.nbu.paisa.merchant" to "gpay",
            "com.google.android.apps.nbu.paisa.user" to "gpay",
            "com.bharatpe.merchant" to "bharatpe",
            "com.bharatpe.app" to "bharatpe",
            "com.postpe.app" to "bharatpe",
            "in.org.npci.upiapp" to "bhim",
            "in.amazon.mShop.android.shopping" to "amazon",
            "com.amazon.mShop.android.shopping" to "amazon"
        )

        private val VPA_HANDLE_PROVIDER_BUCKETS = mapOf(
            "ybl" to "phonepe",
            "ibl" to "phonepe",
            "axl" to "phonepe",
            "paytm" to "paytm",
            "ptyes" to "paytm",
            "ptaxis" to "paytm",
            "pthdfc" to "paytm",
            "ptsbi" to "paytm",
            "pticici" to "paytm",
            "okaxis" to "gpay",
            "okhdfcbank" to "gpay",
            "okicici" to "gpay",
            "oksbi" to "gpay",
            "yespay" to "bharatpe",
            "bharatpe" to "bharatpe",
            "postpe" to "bharatpe",
            "upi" to "bhim",
            "apl" to "amazon",
            "yapl" to "amazon",
            "rapl" to "amazon",
            "kotak" to "kotak",
            "kaypay" to "kotak",
            "kmb" to "kotak",
            "hdfcbank" to "hdfc",
            "icici" to "icici",
            "sbi" to "sbi",
            "axisbank" to "axis",
            "axis" to "axis"
        )

        data class ResolvedQrRoute(
            val merchantId: String,
            val branchNote: String,
            val authToken: String
        )

        private fun containsWholePhraseLower(haystackLower: String, needleLower: String): Boolean {
            if (haystackLower.isEmpty() || needleLower.isEmpty()) return false
            val re = Regex("(?:^|[^a-z0-9])\${Regex.escape(needleLower)}(?:$|[^a-z0-9])", RegexOption.IGNORE_CASE)
            return re.containsMatchIn(haystackLower)
        }

        private fun inferReceiverBucket(pkg: String, appName: String, rawLower: String): String? {
            val cleanPkg = pkg.trim().lowercase(Locale.ROOT)
            RECEIVER_PACKAGE_PROVIDER_BUCKETS[cleanPkg]?.let { return it }
            val appLower = appName.trim().lowercase(Locale.ROOT)
            val text = "\$appLower \$rawLower"
            if (cleanPkg == "sms.bank" || appLower == "bank sms" || appLower.endsWith(" bank") || appLower == "sbi") {
                return when {
                    Regex("""\\bkotak(?:811|b|\\s+mahindra|\\s+bank)?\\b|\\bkbank\\b""").containsMatchIn(text) -> "kotak"
                    Regex("""\\bhdfc(?:\\s+bank)?\\b""").containsMatchIn(text) -> "hdfc"
                    Regex("""\\bicici(?:\\s+bank)?\\b""").containsMatchIn(text) -> "icici"
                    Regex("""\\b(?:sbi|state\\s+bank(?:\\s+of\\s+india)?)\\b""").containsMatchIn(text) -> "sbi"
                    Regex("""\\baxis(?:\\s+bank)?\\b""").containsMatchIn(text) -> "axis"
                    else -> null
                }
            }
            return null
        }

        private fun extractMentionedAccountLast4Set(rawText: String): Set<String> {
            val matches = HashSet<String>()
            if (rawText.isBlank()) return matches
            val patterns = arrayOf(
                Regex("""\\b(?:a/?c|acct?|account|ac)(?:\\s+no\\.?)?(?:\\s+ending(?:\\s+with)?)?[\\s:.-]*(?:[x*]+\\s*)?(\\d{4})\\b""", RegexOption.IGNORE_CASE),
                Regex("""(?:[x*]{2,}|\\bending(?:\\s+with)?\\s+)(\\d{4})\\b""", RegexOption.IGNORE_CASE)
            )
            for (re in patterns) {
                for (m in re.findAll(rawText)) {
                    val last4 = m.groupValues.getOrNull(1).orEmpty()
                    if (last4.length == 4) matches.add(last4)
                }
            }
            return matches
        }

        private fun resolveRouteForPayment(
            context: Context,
            pkg: String,
            parsed: ParsedNativeUpiPayment
        ): ResolvedQrRoute {
            val cfg = UpiNotificationModule.getBackendConfig(context)
            val defaultRoute = ResolvedQrRoute(
                merchantId = cfg.merchantId.trim(),
                branchNote = UpiNotificationModule.getBranchNote(context),
                authToken = cfg.authToken.trim()
            )
            val roster = UpiNotificationModule.getQrRoster(context).filter {
                it.merchantId.isNotEmpty() && !it.merchantId.startsWith("local_")
            }
            if (roster.size <= 1) return defaultRoute

            val rawLower = parsed.rawText.lowercase(Locale.ROOT).replace(Regex("""\\s+"""), " ").trim()
            val payerVpaLower = parsed.payerVpa.trim().lowercase(Locale.ROOT)
            val pkgLower = pkg.trim().lowercase(Locale.ROOT)
            val isSmsSignal = UpiNotificationModule.isSmsSourcePackage(context, pkg) ||
                pkgLower == "sms.bank" ||
                parsed.appName.trim().lowercase(Locale.ROOT) == "bank sms" ||
                parsed.appName.trim().lowercase(Locale.ROOT).endsWith(" bank") ||
                parsed.appName.trim().lowercase(Locale.ROOT) == "sbi"

            if (rawLower.isNotEmpty()) {
                for (qr in roster) {
                    val qrVpa = qr.vpa.trim().lowercase(Locale.ROOT)
                    if (qrVpa.isEmpty() || qrVpa == payerVpaLower) continue
                    if (containsWholePhraseLower(rawLower, qrVpa)) {
                        return ResolvedQrRoute(
                            merchantId = qr.merchantId,
                            branchNote = qr.branchNote,
                            authToken = qr.authToken.ifBlank { defaultRoute.authToken }
                        )
                    }
                }

                val mentionedLast4 = extractMentionedAccountLast4Set(parsed.rawText)
                if (mentionedLast4.isNotEmpty()) {
                    val last4Matches = roster.filter { qr ->
                        qr.linkedAccountLast4.length == 4 && mentionedLast4.contains(qr.linkedAccountLast4)
                    }
                    if (last4Matches.size == 1) {
                        val qr = last4Matches[0]
                        return ResolvedQrRoute(
                            merchantId = qr.merchantId,
                            branchNote = qr.branchNote,
                            authToken = qr.authToken.ifBlank { defaultRoute.authToken }
                        )
                    }
                }
            }

            if (pkgLower.isNotEmpty() || isSmsSignal) {
                val pkgMatches = roster.filter { qr ->
                    val pkgs = qr.preferredPackages
                    if (pkgs.isEmpty()) false
                    else if (pkgLower.isNotEmpty() && pkgs.contains(pkgLower)) true
                    else isSmsSignal && pkgs.contains("sms.bank")
                }
                if (pkgMatches.size == 1) {
                    val qr = pkgMatches[0]
                    return ResolvedQrRoute(
                        merchantId = qr.merchantId,
                        branchNote = qr.branchNote,
                        authToken = qr.authToken.ifBlank { defaultRoute.authToken }
                    )
                }
            }

            if (rawLower.isNotEmpty()) {
                val withNotes = roster
                    .map { it to it.branchNote.replace(Regex("""\\s+"""), " ").trim().lowercase(Locale.ROOT) }
                    .filter { it.second.length >= 2 }
                    .sortedByDescending { it.second.length }
                for ((qr, noteLower) in withNotes) {
                    if (containsWholePhraseLower(rawLower, noteLower)) {
                        return ResolvedQrRoute(
                            merchantId = qr.merchantId,
                            branchNote = qr.branchNote,
                            authToken = qr.authToken.ifBlank { defaultRoute.authToken }
                        )
                    }
                }

                val genericNames = setOf("shop qr", "soundbox shop", "merchant", "store", "my shop")
                val nameMatches = roster.filter { qr ->
                    val n = qr.businessName.replace(Regex("""\\s+"""), " ").trim().lowercase(Locale.ROOT)
                    n.length >= 3 && !genericNames.contains(n) && containsWholePhraseLower(rawLower, n)
                }
                if (nameMatches.size == 1) {
                    val qr = nameMatches[0]
                    return ResolvedQrRoute(
                        merchantId = qr.merchantId,
                        branchNote = qr.branchNote,
                        authToken = qr.authToken.ifBlank { defaultRoute.authToken }
                    )
                }
            }

            val bucket = inferReceiverBucket(pkg, parsed.appName, rawLower)
            if (bucket != null) {
                val bucketMatches = roster.filter { qr ->
                    val handle = qr.vpa.trim().lowercase(Locale.ROOT).substringAfter('@', "")
                    VPA_HANDLE_PROVIDER_BUCKETS[handle] == bucket
                }
                if (bucketMatches.size == 1) {
                    val qr = bucketMatches[0]
                    return ResolvedQrRoute(
                        merchantId = qr.merchantId,
                        branchNote = qr.branchNote,
                        authToken = qr.authToken.ifBlank { defaultRoute.authToken }
                    )
                }
            }

            return defaultRoute
        }

        private fun dispatchAcceptedPayment(
            context: Context,
            pkg: String,
            title: String,
            body: String,
            installedAppLabel: String,
            parsed: ParsedNativeUpiPayment,
            isSmsSource: Boolean = UpiNotificationModule.isSmsSourcePackage(context, pkg)
        ) {
            val backendCfg = UpiNotificationModule.getBackendConfig(context)
            if (!markPaymentIfNew(context, pkg, parsed, isSmsSource)) {
                appendDiagnosticLog(
                    context = context,
                    pkg = pkg,
                    preview = parsed.rawText.take(140),
                    outcome = "Duplicate skipped (\${parsed.utr})"
                )
                return
            }

            val route = resolveRouteForPayment(context, pkg, parsed)
            val soundboxActive = UpiNotificationModule.isSoundboxActive(context)
            val audioPrefs = UpiNotificationModule.getAudioPrefs(context)

            if (soundboxActive) {
                val localizedSpeech = VoiceTemplates.buildAnnouncement(
                    amount = parsed.amount,
                    appName = parsed.appName,
                    langTag = audioPrefs.langTag,
                    payerName = parsed.payerName,
                    announceAppName = audioPrefs.announceAppName,
                    announcePayerName = audioPrefs.announcePayerName
                )
                val englishFallback = VoiceTemplates.buildAnnouncement(
                    amount = parsed.amount,
                    appName = parsed.appName,
                    langTag = "en-IN",
                    payerName = parsed.payerName,
                    announceAppName = audioPrefs.announceAppName,
                    announcePayerName = audioPrefs.announcePayerName
                )
                SoundboxAudioPlayer.speak(
                    context = context,
                    text = localizedSpeech,
                    fallbackEnglishText = englishFallback,
                    langTag = audioPrefs.langTag,
                    rate = audioPrefs.rate,
                    pitch = audioPrefs.pitch,
                    playChime = audioPrefs.playChime
                )
            }

            appendDiagnosticLog(
                context = context,
                pkg = pkg,
                preview = parsed.rawText.take(140),
                outcome = if (soundboxActive) "Spoken ₹\${parsed.amount} (\${parsed.appName})" else "Logged muted ₹\${parsed.amount}"
            )

            val cleanMerchant = route.merchantId.trim()
            val willUploadNatively = backendCfg.role == "owner" &&
                backendCfg.backendUrl.isNotBlank() &&
                route.authToken.isNotBlank() &&
                cleanMerchant.isNotBlank() &&
                !cleanMerchant.startsWith("local_")

            if (UpiNotificationModule.hasActiveBridge()) {
                UpiNotificationModule.emitNotification(
                    packageName = pkg,
                    title = title,
                    body = body,
                    alreadyAnnounced = soundboxActive,
                    utr = parsed.utr,
                    hasExplicitUtr = parsed.hasExplicitUtr,
                    nativeUploading = willUploadNatively,
                    appLabel = installedAppLabel
                )
            } else {
                persistPendingTransaction(context, parsed, route)
            }
            ingestToBackendAsync(context, parsed, route)
        }

        private fun isSyntheticUtrValue(cleanUtr: String): Boolean {
            if (cleanUtr.isEmpty()) return true
            val upper = cleanUtr.uppercase()
            return upper.startsWith("NTF") ||
                upper.startsWith("FCM") ||
                upper.startsWith("SIM") ||
                upper.startsWith("LOC") ||
                (upper.startsWith("UTR") && upper.length >= 13 && upper.substring(3).all { it.isDigit() })
        }

        private fun isSmsSignalSource(pkgOrApp: String): Boolean {
            val lower = pkgOrApp.trim().lowercase(Locale.ROOT)
            return UpiTextParser.isSmsPackage(lower) ||
                lower == "sms.bank" ||
                lower == "bank sms" ||
                lower == "sbi" ||
                lower.endsWith(" bank") ||
                lower.contains("messaging") ||
                lower.contains("smsorganizer") ||
                lower.contains(".mms")
        }

        private fun hasMatchingActiveSignal(
            activeList: List<JSONObject>,
            now: Long,
            windowMs: Long,
            amountCents: Long,
            rawHash: String,
            hasExplicitUtr: Boolean,
            cleanUtr: String,
            isSms: Boolean,
            payerNorm: String
        ): Boolean {
            for (entry in activeList) {
                val ts = entry.optLong("ts", 0L)
                val prevIsSms = entry.optBoolean("sms", false)
                val effectiveWindowMs = if (isSms != prevIsSms) maxOf(windowMs, SMS_COMPANION_WINDOW_MS) else windowMs
                if ((now - ts) > effectiveWindowMs) continue
                val prevCents = entry.optLong("cents", -1L)
                if (prevCents != amountCents) continue

                val prevRawHash = entry.optString("raw", "")
                if (rawHash.isNotEmpty() && prevRawHash.isNotEmpty() && rawHash == prevRawHash) {
                    return true
                }

                val prevExp = entry.optBoolean("exp", false)
                val prevUtr = entry.optString("utr", "")
                if (areDistinctExplicitPaymentsByUtr(cleanUtr, hasExplicitUtr, isSms, prevUtr, prevExp, prevIsSms)) {
                    continue
                }

                val prevPayer = entry.optString("payer", "")
                val distinctNamedPayers = !isSms && !prevIsSms &&
                    payerNorm.isNotEmpty() && prevPayer.isNotEmpty() &&
                    payerNorm != "customer" && prevPayer != "customer" &&
                    payerNorm != prevPayer
                if (distinctNamedPayers) {
                    continue
                }
                return true
            }
            return false
        }

        private fun isAlreadyClaimedLocked(context: Context, parsed: ParsedNativeUpiPayment): Boolean {
            synchronized(dedupLock) {
                val now = System.currentTimeMillis()
                val cleanUtr = parsed.utr.trim()
                val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                val seen = prefs.getStringSet(KEY_SEEN_UTRS, emptySet()) ?: emptySet()
                if (cleanUtr.isNotEmpty() && seen.contains("utr:\$cleanUtr")) {
                    return true
                }
                val amountCents = Math.round(parsed.amount * 100.0)
                val rawNorm = parsed.rawText.trim().lowercase().replace(Regex("\\\\s+"), " ")
                val rawHash = if (rawNorm.isNotEmpty()) rawNorm.hashCode().toString() else ""
                val recentRaw = prefs.getString(KEY_RECENT_SIGNALS, "[]") ?: "[]"
                val prevArr = try { JSONArray(recentRaw) } catch (_: Exception) { JSONArray() }
                val activeList = mutableListOf<JSONObject>()
                for (i in 0 until prevArr.length()) {
                    val obj = prevArr.optJSONObject(i) ?: continue
                    val ts = obj.optLong("ts", 0L)
                    if ((now - ts) <= SIGNAL_RETENTION_MS) activeList.add(obj)
                }
                return hasMatchingActiveSignal(
                    activeList = activeList,
                    now = now,
                    windowMs = SMS_COMPANION_WINDOW_MS,
                    amountCents = amountCents,
                    rawHash = rawHash,
                    hasExplicitUtr = parsed.hasExplicitUtr,
                    cleanUtr = cleanUtr,
                    isSms = true,
                    payerNorm = parsed.payerName.trim().lowercase()
                )
            }
        }

        private fun claimSignalLocked(
            context: Context,
            txId: String,
            utr: String,
            hasExplicitUtr: Boolean,
            amount: Double,
            pkgOrApp: String,
            payerName: String,
            rawText: String,
            windowMs: Long,
            isSmsOverride: Boolean? = null
        ): Boolean {
            synchronized(dedupLock) {
                val now = System.currentTimeMillis()
                val cleanTxId = txId.trim()
                val cleanUtr = utr.trim()
                val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                val seen = prefs.getStringSet(KEY_SEEN_UTRS, emptySet())?.toMutableSet() ?: mutableSetOf()

                if (cleanTxId.isNotEmpty() && seen.contains("txid:\$cleanTxId")) {
                    return false
                }
                if (cleanUtr.isNotEmpty() && seen.contains("utr:\$cleanUtr")) {
                    return false
                }

                val amountCents = Math.round(amount * 100.0)
                val rawNorm = rawText.trim().lowercase().replace(Regex("\\\\s+"), " ")
                val rawHash = if (rawNorm.isNotEmpty()) rawNorm.hashCode().toString() else ""
                val payerNorm = payerName.trim().lowercase()
                val isSms = isSmsOverride ?: isSmsSignalSource(pkgOrApp)

                val recentRaw = prefs.getString(KEY_RECENT_SIGNALS, "[]") ?: "[]"
                val prevArr = try { JSONArray(recentRaw) } catch (_: Exception) { JSONArray() }
                val activeList = mutableListOf<JSONObject>()

                for (i in 0 until prevArr.length()) {
                    val obj = prevArr.optJSONObject(i) ?: continue
                    val ts = obj.optLong("ts", 0L)
                    if ((now - ts) <= SIGNAL_RETENTION_MS) {
                        activeList.add(obj)
                    }
                }

                if (hasMatchingActiveSignal(
                        activeList = activeList,
                        now = now,
                        windowMs = windowMs,
                        amountCents = amountCents,
                        rawHash = rawHash,
                        hasExplicitUtr = hasExplicitUtr,
                        cleanUtr = cleanUtr,
                        isSms = isSms,
                        payerNorm = payerNorm
                    )
                ) {
                    if (cleanTxId.isNotEmpty()) seen.add("txid:\$cleanTxId")
                    if (cleanUtr.isNotEmpty()) seen.add("utr:\$cleanUtr")
                    prefs.edit().putStringSet(KEY_SEEN_UTRS, seen).apply()
                    return false
                }

                if (cleanTxId.isNotEmpty()) seen.add("txid:\$cleanTxId")
                if (cleanUtr.isNotEmpty()) seen.add("utr:\$cleanUtr")
                val nextSeen = if (seen.size > 200) {
                    seen.toList().takeLast(140).toMutableSet()
                } else {
                    seen
                }

                val newRecord = JSONObject().apply {
                    put("ts", now)
                    put("cents", amountCents)
                    put("utr", cleanUtr)
                    put("exp", hasExplicitUtr)
                    put("sms", isSms)
                    put("payer", payerNorm)
                    put("raw", rawHash)
                }
                activeList.add(newRecord)
                val nextArr = JSONArray()
                for (item in activeList.takeLast(25)) {
                    nextArr.put(item)
                }

                prefs.edit()
                    .putStringSet(KEY_SEEN_UTRS, nextSeen)
                    .putString(KEY_RECENT_SIGNALS, nextArr.toString())
                    .apply()
                return true
            }
        }

        private fun markPaymentIfNew(
            context: Context,
            pkg: String,
            parsed: ParsedNativeUpiPayment,
            isSmsSource: Boolean = UpiNotificationModule.isSmsSourcePackage(context, pkg)
        ): Boolean {
            return claimSignalLocked(
                context = context,
                txId = "",
                utr = parsed.utr,
                hasExplicitUtr = parsed.hasExplicitUtr,
                amount = parsed.amount,
                pkgOrApp = pkg.ifBlank { parsed.appName },
                payerName = parsed.payerName,
                rawText = parsed.rawText,
                windowMs = SAME_CHANNEL_WINDOW_MS,
                isSmsOverride = isSmsSource
            )
        }

        fun markRemoteCreditIfNew(
            context: Context,
            txId: String = "",
            utr: String,
            amount: Double,
            appName: String = "UPI",
            payerName: String = "Customer"
        ): Boolean {
            val cleanTxId = txId.trim()
            val cleanUtr = utr.trim()
            val explicitUtr = !isSyntheticUtrValue(cleanUtr)
            if (cleanTxId.isNotEmpty() || cleanUtr.isNotEmpty()) {
                synchronized(dedupLock) {
                    val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                    val seen = prefs.getStringSet(KEY_SEEN_UTRS, emptySet())?.toMutableSet() ?: mutableSetOf()
                    val duplicateByTx = cleanTxId.isNotEmpty() && seen.contains("txid:\$cleanTxId")
                    val duplicateByUtr = cleanUtr.isNotEmpty() && seen.contains("utr:\$cleanUtr")
                    if (duplicateByTx || duplicateByUtr) {
                        var mutated = false
                        if (cleanTxId.isNotEmpty() && seen.add("txid:\$cleanTxId")) mutated = true
                        if (cleanUtr.isNotEmpty() && seen.add("utr:\$cleanUtr")) mutated = true
                        if (mutated) {
                            val nextSeen = if (seen.size > 200) seen.toList().takeLast(140).toMutableSet() else seen
                            prefs.edit().putStringSet(KEY_SEEN_UTRS, nextSeen).apply()
                        }
                        return false
                    }
                    if (cleanTxId.isNotEmpty()) seen.add("txid:\$cleanTxId")
                    if (cleanUtr.isNotEmpty()) seen.add("utr:\$cleanUtr")
                    val nextSeen = if (seen.size > 200) {
                        seen.toList().takeLast(140).toMutableSet()
                    } else {
                        seen
                    }
                    prefs.edit().putStringSet(KEY_SEEN_UTRS, nextSeen).apply()
                    return true
                }
            }
            return claimSignalLocked(
                context = context,
                txId = cleanTxId,
                utr = cleanUtr,
                hasExplicitUtr = explicitUtr,
                amount = amount,
                pkgOrApp = appName,
                payerName = payerName,
                rawText = "",
                windowMs = 8000L
            )
        }

        private fun persistPendingTransaction(
            context: Context,
            tx: ParsedNativeUpiPayment,
            route: ResolvedQrRoute? = null
        ) {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val existingRaw = prefs.getString(KEY_PENDING_TX, "[]") ?: "[]"
            val arr = try { JSONArray(existingRaw) } catch (_: Exception) { JSONArray() }
            val branchNote = route?.branchNote?.takeIf { it.isNotEmpty() } ?: UpiNotificationModule.getBranchNote(context)
            val obj = JSONObject().apply {
                put("amount", tx.amount)
                put("payerName", tx.payerName)
                put("payerVpa", tx.payerVpa)
                put("appName", tx.appName)
                put("utr", tx.utr)
                put("rawText", tx.rawText)
                if (!route?.merchantId.isNullOrBlank()) {
                    put("merchantId", route?.merchantId)
                }
                if (branchNote.isNotEmpty()) {
                    put("branchNote", branchNote)
                }
                put("createdAt", System.currentTimeMillis())
            }
            arr.put(obj)
            prefs.edit().putString(KEY_PENDING_TX, arr.toString()).apply()
        }

        private fun ingestToBackendAsync(
            context: Context,
            tx: ParsedNativeUpiPayment,
            route: ResolvedQrRoute? = null
        ) {
            val cfg = UpiNotificationModule.getBackendConfig(context)
            val cleanMerchant = (route?.merchantId ?: cfg.merchantId).trim()
            val targetAuthToken = (route?.authToken ?: cfg.authToken).trim()
            if (cfg.role != "owner" || cfg.backendUrl.isBlank() || targetAuthToken.isBlank() || cleanMerchant.isBlank() || cleanMerchant.startsWith("local_")) return

            networkExecutor.execute {
                val pm = context.applicationContext.getSystemService(Context.POWER_SERVICE) as? PowerManager
                val wakeLock: PowerManager.WakeLock? = try {
                    pm?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "soundbox:IngestWakeLock")?.apply {
                        acquire(90000L)
                    }
                } catch (_: Exception) {
                    null
                }
                var uploaded = false
                var lastStatus = 0
                var lastError = ""
                val branchNote = route?.branchNote?.trim().orEmpty().ifEmpty { UpiNotificationModule.getBranchNote(context) }
                try {
                    val body = JSONObject().apply {
                        put("merchantId", cleanMerchant)
                        put("amount", tx.amount)
                        put("payerName", tx.payerName)
                        put("payerVpa", tx.payerVpa)
                        put("appName", tx.appName)
                        put("utr", tx.utr)
                        put("rawText", tx.rawText)
                        if (branchNote.isNotEmpty()) {
                            put("branchNote", branchNote)
                        }
                    }.toString()

                    for (attempt in 0..2) {
                        var conn: HttpURLConnection? = null
                        try {
                            val url = URL(cfg.backendUrl.trimEnd('/') + "/api/transactions/ingest")
                            conn = (url.openConnection() as HttpURLConnection).apply {
                                requestMethod = "POST"
                                connectTimeout = 15000
                                readTimeout = 20000
                                doOutput = true
                                setRequestProperty("Content-Type", "application/json")
                                if (targetAuthToken.isNotBlank()) {
                                    setRequestProperty("Authorization", "Bearer " + targetAuthToken)
                                }
                            }

                            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
                                writer.write(body)
                                writer.flush()
                            }
                            val status = conn.responseCode
                            lastStatus = status
                            if (status in 200..299) {
                                uploaded = true
                                break
                            }
                            if (status in 400..404) {
                                lastError = "HTTP \$status"
                                break
                            }
                            lastError = "HTTP \$status"
                        } catch (e: Exception) {
                            lastError = e.message ?: e.javaClass.simpleName
                            if (attempt < 2) {
                                try { Thread.sleep(3000L * (attempt + 1)) } catch (_: Exception) {}
                            }
                        } finally {
                            conn?.disconnect()
                        }
                    }

                    if (!uploaded) {
                        appendDiagnosticLog(
                            context = context,
                            pkg = "cloud.sync",
                            preview = "₹\${tx.amount} from \${tx.payerName}",
                            outcome = "Cloud upload failed (\${lastError.ifBlank { "HTTP \$lastStatus" }})"
                        )
                        persistPendingTransaction(context, tx, route)
                    }
                } finally {
                    try {
                        if (wakeLock?.isHeld == true) wakeLock.release()
                    } catch (_: Exception) {}
                }
            }
        }

        fun appendDiagnosticLog(
            context: Context,
            pkg: String,
            preview: String,
            outcome: String
        ) {
            try {
                val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                val existingRaw = prefs.getString(KEY_DIAGNOSTIC_LOG, "[]") ?: "[]"
                val prevArr = try { JSONArray(existingRaw) } catch (_: Exception) { JSONArray() }
                val nextArr = JSONArray()
                val entry = JSONObject().apply {
                    put("ts", System.currentTimeMillis())
                    put("pkg", pkg)
                    put("preview", preview)
                    put("outcome", outcome)
                }
                nextArr.put(entry)
                val keep = minOf(prevArr.length(), 14)
                for (i in 0 until keep) {
                    nextArr.put(prevArr.get(i))
                }
                prefs.edit().putString(KEY_DIAGNOSTIC_LOG, nextArr.toString()).apply()
            } catch (_: Exception) {}
        }

        fun isNotificationAccessEnabled(context: Context): Boolean {
            return try {
                val flat = Settings.Secure.getString(
                    context.contentResolver,
                    "enabled_notification_listeners"
                ) ?: ""
                val expected = ComponentName(
                    context,
                    UpiNotificationListenerService::class.java
                ).flattenToString()
                flat.contains(expected) || flat.contains(context.packageName)
            } catch (_: Exception) {
                false
            }
        }

        fun requestRebindIfAllowed(context: Context, forceToggleComponent: Boolean = false) {
            if (!isNotificationAccessEnabled(context)) return
            val componentName = ComponentName(context, UpiNotificationListenerService::class.java)
            if (forceToggleComponent) {
                try {
                    val pm = context.packageManager
                    pm.setComponentEnabledSetting(
                        componentName,
                        PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                        PackageManager.DONT_KILL_APP
                    )
                    pm.setComponentEnabledSetting(
                        componentName,
                        PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
                        PackageManager.DONT_KILL_APP
                    )
                } catch (_: Exception) {}
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                try {
                    requestRebind(componentName)
                } catch (_: Exception) {}
            }
        }
    }
}
`;
}

function buildModuleKt(packageName) {
    return `package ${escapeKotlinPackage(packageName)}.soundbox

import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.drawable.BitmapDrawable
import android.graphics.drawable.Drawable
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.provider.Telephony
import android.speech.tts.TextToSpeech
import android.speech.tts.Voice
import android.util.Base64
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.google.firebase.messaging.FirebaseMessaging
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.ByteArrayOutputStream
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean

class UpiNotificationModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext), LifecycleEventListener {

    private val mainHandler = Handler(Looper.getMainLooper())

    init {
        activeContext = reactContext
        reactContext.addLifecycleEventListener(this)
        mainHandler.post {
            SoundboxAudioPlayer.registerVolumeGuard(reactContext)
            emitVolumeChanged(SoundboxAudioPlayer.getMediaVolumePercent(reactContext))
        }
    }

    override fun onHostResume() {
        emitVolumeChanged(SoundboxAudioPlayer.getMediaVolumePercent(reactContext))
        SoundboxAudioPlayer.registerVolumeGuard(reactContext)
    }

    override fun onHostPause() {}

    override fun onHostDestroy() {
        SoundboxAudioPlayer.unregisterVolumeGuard(reactContext)
    }

    override fun invalidate() {
        reactContext.removeLifecycleEventListener(this)
        SoundboxAudioPlayer.unregisterVolumeGuard(reactContext)
        super.invalidate()
    }

    override fun getName(): String = "UpiNotificationListener"

    @ReactMethod
    fun isPermissionGranted(promise: Promise) {
        val granted = UpiNotificationListenerService.isNotificationAccessEnabled(reactContext)
        if (granted && !UpiNotificationListenerService.listenerConnected) {
            UpiNotificationListenerService.requestRebindIfAllowed(reactContext)
        }
        promise.resolve(granted)
    }

    @ReactMethod
    fun isListenerBound(promise: Promise) {
        promise.resolve(UpiNotificationListenerService.listenerConnected)
    }

    @ReactMethod
    fun requestListenerRebind(promise: Promise) {
        UpiNotificationListenerService.requestRebindIfAllowed(reactContext, forceToggleComponent = true)
        promise.resolve(true)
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
    fun openAppInfoSettings(promise: Promise) {
        try {
            val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                data = Uri.parse("package:" + reactContext.packageName)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            reactContext.startActivity(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("OPEN_APP_INFO_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun setWatchedPackages(packages: ReadableArray, promise: Promise) {
        val next = mutableSetOf<String>()
        for (i in 0 until packages.size()) {
            packages.getString(i)?.let { next.add(it) }
        }
        val prefs = reactContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit().putStringSet(KEY_WATCHED_PACKAGES, next).commit()
        promise.resolve(null)
    }

    @ReactMethod
    fun setUniversalListen(enabled: Boolean, promise: Promise) {
        val prefs = reactContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit().putBoolean(KEY_UNIVERSAL_LISTEN, enabled).commit()
        promise.resolve(null)
    }

    @ReactMethod
    fun setSoundboxActive(active: Boolean, promise: Promise) {
        val prefs = reactContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit().putBoolean(KEY_SOUNDBOX_ACTIVE, active).commit()
        promise.resolve(null)
    }

    @ReactMethod
    fun setAutoMaxVolume(enabled: Boolean, promise: Promise) {
        val prefs = reactContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit().putBoolean(KEY_AUTO_MAX_VOLUME, enabled).apply()
        promise.resolve(null)
    }

    @ReactMethod
    fun ensureMaxVolume(force: Boolean, promise: Promise) {
        val res = SoundboxAudioPlayer.ensureFullMediaVolume(reactContext, respectAutoToggle = !force)
        emitVolumeChanged(res.percent)
        val map = Arguments.createMap().apply {
            putInt("percent", res.percent)
            putInt("current", res.current)
            putInt("max", res.max)
            putBoolean("isFixed", res.isFixed)
            putBoolean("dndBlocked", res.dndBlocked)
        }
        promise.resolve(map)
    }

    @ReactMethod
    fun isNotificationPolicyAccessGranted(promise: Promise) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
            promise.resolve(true)
            return
        }
        val nm = reactContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        promise.resolve(nm.isNotificationPolicyAccessGranted)
    }

    @ReactMethod
    fun openNotificationPolicySettings(promise: Promise) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                val intent = Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                reactContext.startActivity(intent)
            }
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("DND_SETTINGS_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun setVoiceLanguage(languageTag: String, promise: Promise) {
        val prefs = reactContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit().putString(KEY_VOICE_LANG, languageTag).apply()
        promise.resolve(null)
    }

    @ReactMethod
    fun setVoiceName(voiceName: String, promise: Promise) {
        val prefs = reactContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit().putString(KEY_VOICE_NAME, voiceName).apply()
        promise.resolve(null)
    }

    @ReactMethod
    fun setVoiceProfile(
        profileId: String,
        gender: String,
        fallbackPitch: Double,
        variantIndex: Int,
        promise: Promise
    ) {
        val prefs = reactContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .putString(KEY_VOICE_PROFILE_ID, profileId)
            .putString(KEY_VOICE_GENDER, gender.lowercase(Locale.ROOT).trim())
            .putFloat(KEY_VOICE_FALLBACK_PITCH, fallbackPitch.toFloat())
            .putInt(KEY_VOICE_VARIANT_INDEX, variantIndex.coerceAtLeast(0))
            .apply()
        promise.resolve(null)
    }

    @ReactMethod
    fun getAvailableTtsVoices(promise: Promise) {
        val settled = AtomicBoolean(false)
        val ttsRef = arrayOfNulls<TextToSpeech>(1)
        val timeoutRunnable = Runnable {
            if (settled.compareAndSet(false, true)) {
                try { ttsRef[0]?.shutdown() } catch (_: Exception) {}
                promise.resolve(Arguments.createArray())
            }
        }
        mainHandler.postDelayed(timeoutRunnable, 4000L)

        try {
            ttsRef[0] = TextToSpeech(reactContext) { status ->
                mainHandler.removeCallbacks(timeoutRunnable)
                if (!settled.compareAndSet(false, true)) {
                    try { ttsRef[0]?.shutdown() } catch (_: Exception) {}
                    return@TextToSpeech
                }
                try {
                    val result = Arguments.createArray()
                    if (status == TextToSpeech.SUCCESS) {
                        val voices = try { ttsRef[0]?.voices } catch (_: Exception) { null }
                        voices?.forEach { voice ->
                            val featuresArr = Arguments.createArray()
                            val featureSet = try { voice.features } catch (_: Exception) { null }
                            featureSet?.forEach { feat ->
                                if (!feat.isNullOrBlank()) {
                                    featuresArr.pushString(feat)
                                }
                            }
                            val map = Arguments.createMap().apply {
                                putString("identifier", voice.name ?: "")
                                putString("name", voice.name ?: "")
                                putString("language", voice.locale?.toLanguageTag() ?: "")
                                putString(
                                    "quality",
                                    if (voice.quality >= Voice.QUALITY_HIGH) "Enhanced" else "Default"
                                )
                                putBoolean("isNetworkRequired", voice.isNetworkConnectionRequired)
                                putArray("features", featuresArr)
                            }
                            result.pushMap(map)
                        }
                    }
                    promise.resolve(result)
                } catch (_: Exception) {
                    promise.resolve(Arguments.createArray())
                } finally {
                    try { ttsRef[0]?.shutdown() } catch (_: Exception) {}
                }
            }
        } catch (_: Exception) {
            mainHandler.removeCallbacks(timeoutRunnable)
            if (settled.compareAndSet(false, true)) {
                promise.resolve(Arguments.createArray())
            }
        }
    }

    @ReactMethod
    fun setAudioPrefs(
        rate: Double,
        pitch: Double,
        playChime: Boolean,
        announceAppName: Boolean,
        announcePayerName: Boolean,
        promise: Promise
    ) {
        val prefs = reactContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit()
            .putFloat(KEY_SPEECH_RATE, rate.toFloat())
            .putFloat(KEY_SPEECH_PITCH, pitch.toFloat())
            .putBoolean(KEY_PLAY_CHIME, playChime)
            .putBoolean(KEY_ANNOUNCE_APP_NAME, announceAppName)
            .putBoolean(KEY_ANNOUNCE_PAYER_NAME, announcePayerName)
            .apply()
        promise.resolve(null)
    }

    @ReactMethod
    fun speakAnnouncement(
        text: String,
        fallbackEnglishText: String,
        languageTag: String,
        rate: Double,
        pitch: Double,
        playChime: Boolean,
        promise: Promise
    ) {
        try {
            SoundboxAudioPlayer.speak(
                context = reactContext,
                text = text,
                fallbackEnglishText = fallbackEnglishText,
                langTag = languageTag,
                rate = rate.toFloat(),
                pitch = pitch.toFloat(),
                playChime = playChime
            )
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("SPEAK_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun playChimeOnly(promise: Promise) {
        try {
            SoundboxAudioPlayer.playChimeOnly(reactContext)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("CHIME_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun stopSpeaking(promise: Promise) {
        SoundboxAudioPlayer.stopAll()
        promise.resolve(true)
    }

    @ReactMethod
    fun setBackendConfig(
        backendUrl: String,
        merchantId: String,
        authToken: String,
        deviceRole: String,
        deviceName: String?,
        deviceId: String?,
        promise: Promise
    ) {
        val prefs = reactContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val cleanName = (deviceName ?: "Counter Android").ifBlank { "Counter Android" }
        val cleanId = deviceId ?: ""
        val connectionChanged =
            (prefs.getString(KEY_BACKEND_URL, "") ?: "") != backendUrl ||
                (prefs.getString(KEY_MERCHANT_ID, "") ?: "") != merchantId ||
                (prefs.getString(KEY_AUTH_TOKEN, "") ?: "") != authToken ||
                (prefs.getString(KEY_DEVICE_ROLE, "owner") ?: "owner") != deviceRole ||
                (prefs.getString(KEY_DEVICE_ID, "") ?: "") != cleanId

        prefs.edit()
            .putString(KEY_BACKEND_URL, backendUrl)
            .putString(KEY_MERCHANT_ID, merchantId)
            .putString(KEY_AUTH_TOKEN, authToken)
            .putString(KEY_DEVICE_ROLE, deviceRole)
            .putString(KEY_DEVICE_NAME, cleanName)
            .putString(KEY_DEVICE_ID, cleanId)
            .commit()

        if (connectionChanged) {
            SoundboxForegroundService.reconnectIfRunning(reactContext)
        }
        Thread {
            uploadFcmTokenIfNeededSync(reactContext)
        }.start()
        promise.resolve(null)
    }

    @ReactMethod
    fun isForegroundServiceRunning(promise: Promise) {
        promise.resolve(SoundboxForegroundService.serviceRunning)
    }

    @ReactMethod
    fun getFcmToken(promise: Promise) {
        try {
            FirebaseMessaging.getInstance().token.addOnCompleteListener { task ->
                if (task.isSuccessful) {
                    val token = (task.result ?: "").trim()
                    if (token.isNotEmpty()) {
                        reactContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                            .edit()
                            .putString(KEY_PENDING_FCM_TOKEN, token)
                            .apply()
                        promise.resolve(token)
                    } else {
                        promise.resolve(null)
                    }
                } else {
                    val cached = reactContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                        .getString(KEY_PENDING_FCM_TOKEN, null)
                    promise.resolve(cached?.takeIf { it.isNotBlank() })
                }
            }
        } catch (_: Exception) {
            val cached = reactContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .getString(KEY_PENDING_FCM_TOKEN, null)
            promise.resolve(cached?.takeIf { it.isNotBlank() })
        }
    }

    @ReactMethod
    fun getNativeWsState(promise: Promise) {
        promise.resolve(SoundboxForegroundService.currentWsState)
    }

    @ReactMethod
    fun tryClaimRemotePayment(
        utr: String,
        amount: Double,
        txId: String?,
        appName: String?,
        payerName: String?,
        promise: Promise
    ) {
        promise.resolve(
            UpiNotificationListenerService.markRemoteCreditIfNew(
                context = reactContext,
                txId = txId ?: "",
                utr = utr,
                amount = amount,
                appName = appName ?: "UPI",
                payerName = payerName ?: "Customer"
            )
        )
    }

    @ReactMethod
    fun isTtsLanguageAvailable(languageTag: String, promise: Promise) {
        val effectiveTag = VoiceTemplates.resolveTtsLocaleTag(languageTag)
        var checkTts: TextToSpeech? = null
        checkTts = TextToSpeech(reactContext) { status ->
            try {
                if (status != TextToSpeech.SUCCESS) {
                    promise.resolve(false)
                } else {
                    val code = checkTts?.isLanguageAvailable(Locale.forLanguageTag(effectiveTag))
                        ?: TextToSpeech.LANG_MISSING_DATA
                    promise.resolve(code >= TextToSpeech.LANG_AVAILABLE)
                }
            } catch (_: Exception) {
                promise.resolve(false)
            } finally {
                try { checkTts?.shutdown() } catch (_: Exception) {}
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
            val intent = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            reactContext.startActivity(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("BATTERY_OPT_ERROR", e.message, e)
        }
    }

    private fun drawableToBase64Png(drawable: Drawable?): String {
        if (drawable == null) return ""
        return try {
            val size = 96
            val bitmap = if (drawable is BitmapDrawable && drawable.bitmap != null) {
                Bitmap.createScaledBitmap(drawable.bitmap, size, size, true)
            } else {
                Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888).also { bmp ->
                    val canvas = Canvas(bmp)
                    drawable.setBounds(0, 0, canvas.width, canvas.height)
                    drawable.draw(canvas)
                }
            }
            val out = ByteArrayOutputStream()
            bitmap.compress(Bitmap.CompressFormat.PNG, 90, out)
            val b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
            "data:image/png;base64,$b64"
        } catch (_: Exception) {
            ""
        }
    }

    @ReactMethod
    fun getInstalledPaymentApps(promise: Promise) {
        Thread {
            try {
                val pm = reactContext.packageManager
                val selfPkg = reactContext.packageName
                val seen = HashSet<String>()
                val items = mutableListOf<Triple<String, String, Pair<String, Boolean>>>()

                val defaultCorePackages = setOf(
                    "com.phonepe.app",
                    "com.phonepe.app.business",
                    "com.google.android.apps.nbu.paisa.user",
                    "com.google.android.apps.nbu.paisa.merchant",
                    "net.one97.paytm",
                    "com.paytm.business",
                    "in.org.npci.upiapp",
                    "in.amazon.mShop.android.shopping",
                    "com.amazon.mShop.android.shopping",
                    "com.kotak.bank.mobile",
                    "com.kotak811mobilebankingapp.instantsavingsupiscanandpayrecharge",
                    "com.msf.kbank.mobile"
                )

                val upiIntent = Intent(Intent.ACTION_VIEW, Uri.parse("upi://pay?pa=test@upi&pn=Merchant&cu=INR"))
                val resolved = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    pm.queryIntentActivities(
                        upiIntent,
                        PackageManager.ResolveInfoFlags.of(PackageManager.MATCH_DEFAULT_ONLY.toLong())
                    )
                } else {
                    @Suppress("DEPRECATION")
                    pm.queryIntentActivities(upiIntent, PackageManager.MATCH_DEFAULT_ONLY)
                }

                for (ri in resolved) {
                    val pkg = ri.activityInfo?.packageName ?: continue
                    if (pkg == selfPkg || !seen.add(pkg)) continue
                    val label = try {
                        ri.loadLabel(pm)?.toString()?.trim().orEmpty()
                    } catch (_: Exception) {
                        ""
                    }
                    if (label.isEmpty()) continue
                    val iconUri = drawableToBase64Png(
                        try {
                            ri.loadIcon(pm)
                        } catch (_: Exception) {
                            null
                        }
                    )
                    items.add(Triple(pkg, label, Pair(iconUri, defaultCorePackages.contains(pkg))))
                }

                // Also probe known merchant & UPI payment apps that may not advertise a upi://pay intent
                val knownPaymentPackages = listOf(
                    "com.phonepe.app.business",
                    "com.google.android.apps.nbu.paisa.merchant",
                    "com.paytm.business",
                    "com.bharatpe.merchant",
                    "com.bharatpe.app",
                    "com.postpe.app",
                    "com.phonepe.app",
                    "com.google.android.apps.nbu.paisa.user",
                    "net.one97.paytm",
                    "in.org.npci.upiapp",
                    "in.amazon.mShop.android.shopping",
                    "com.amazon.mShop.android.shopping",
                    "com.dreamplug.androidapp",
                    "com.whatsapp",
                    "com.naviapp",
                    "money.super.payments",
                    "com.mobikwik_new",
                    "com.myairtelapp",
                    "com.jio.myjio",
                    "com.freecharge.android",
                    "com.fampay.in",
                    "com.flipkart.android",
                    "com.whizdm.moneyview.loans",
                    "com.csam.icici.bank.imobile",
                    "com.snapwork.hdfc",
                    "com.hdfcbank.payzapp",
                    "com.sbi.lotusintouch",
                    "com.sbi.upi",
                    "com.axis.mobile",
                    "com.kotak.bank.mobile",
                    "com.kotak811mobilebankingapp.instantsavingsupiscanandpayrecharge",
                    "com.msf.kbank.mobile"
                )
                for (knownPkg in knownPaymentPackages) {
                    if (knownPkg == selfPkg || !seen.add(knownPkg)) continue
                    try {
                        val appInfo = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                            pm.getApplicationInfo(knownPkg, PackageManager.ApplicationInfoFlags.of(0))
                        } else {
                            @Suppress("DEPRECATION")
                            pm.getApplicationInfo(knownPkg, 0)
                        }
                        val appName = pm.getApplicationLabel(appInfo)?.toString()?.trim().orEmpty()
                        if (appName.isEmpty()) continue
                        val iconUri = drawableToBase64Png(pm.getApplicationIcon(appInfo))
                        items.add(Triple(knownPkg, appName, Pair(iconUri, defaultCorePackages.contains(knownPkg))))
                    } catch (_: Exception) {}
                }

                // Also include the device's active SMS app if available for Bank SMS alerts
                val smsPkg = try {
                    Telephony.Sms.getDefaultSmsPackage(reactContext)
                } catch (_: Exception) {
                    null
                }
                if (!smsPkg.isNullOrBlank() && smsPkg != selfPkg && seen.add(smsPkg)) {
                    try {
                        val appInfo = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                            pm.getApplicationInfo(smsPkg, PackageManager.ApplicationInfoFlags.of(0))
                        } else {
                            @Suppress("DEPRECATION")
                            pm.getApplicationInfo(smsPkg, 0)
                        }
                        val appName = pm.getApplicationLabel(appInfo)?.toString()?.trim().orEmpty()
                        val iconUri = drawableToBase64Png(pm.getApplicationIcon(appInfo))
                        items.add(
                            Triple(
                                smsPkg,
                                if (appName.isNotEmpty()) "$appName (Bank SMS)" else "Bank SMS",
                                Pair(iconUri, true)
                            )
                        )
                    } catch (_: Exception) {}
                }

                items.sortWith(compareByDescending<Triple<String, String, Pair<String, Boolean>>> {
                    it.third.second
                }.thenBy { it.second.lowercase(Locale.ROOT) })

                val result = Arguments.createArray()
                for ((pkg, label, meta) in items) {
                    val map = Arguments.createMap()
                    map.putString("packageName", pkg)
                    map.putString("label", label)
                    map.putString("iconDataUri", meta.first)
                    map.putBoolean("isDefault", meta.second)
                    result.pushMap(map)
                }
                promise.resolve(result)
            } catch (e: Exception) {
                promise.reject("INSTALLED_APPS_ERROR", e.message, e)
            }
        }.start()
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
    fun setBranchNote(branchNote: String?, promise: Promise) {
        val prefs = reactContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val clean = (branchNote ?: "").replace(Regex("\\\\s+"), " ").trim().take(60)
        prefs.edit().putString(KEY_BRANCH_NOTE, clean).apply()
        promise.resolve(null)
    }

    @ReactMethod
    fun setQrRoster(qrsJson: String?, promise: Promise) {
        val prefs = reactContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit().putString(KEY_QR_ROSTER, qrsJson ?: "[]").apply()
        SoundboxForegroundService.syncMultiSubscriptionsIfRunning(reactContext)
        promise.resolve(null)
    }

    @ReactMethod
    fun getRecentNotificationsDiagnostic(promise: Promise) {
        val prefs = reactContext.getSharedPreferences(
            UpiNotificationListenerService.PREFS_NAME,
            Context.MODE_PRIVATE
        )
        val raw = prefs.getString(UpiNotificationListenerService.KEY_DIAGNOSTIC_LOG, "[]") ?: "[]"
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

    @ReactMethod
    fun getInstalledAppIcons(packageNames: ReadableArray, promise: Promise) {
        Thread {
            try {
                val pm = reactContext.packageManager
                val result = Arguments.createMap()
                for (i in 0 until packageNames.size()) {
                    val pkg = packageNames.getString(i) ?: continue
                    try {
                        val iconUri = drawableToBase64Png(pm.getApplicationIcon(pkg))
                        if (iconUri.isNotEmpty()) {
                            result.putString(pkg, iconUri)
                        }
                    } catch (_: Exception) {
                        // App not installed or icon unavailable; JS falls back to vector icon
                    }
                }
                promise.resolve(result)
            } catch (e: Exception) {
                promise.reject("ICON_LOAD_ERROR", e.message, e)
            }
        }.start()
    }

    companion object {
        const val PREFS_NAME = "soundbox_module_prefs"
        const val KEY_WATCHED_PACKAGES = "watched_packages"
        const val KEY_UNIVERSAL_LISTEN = "universal_listen"
        const val KEY_VOICE_LANG = "voice_language"
        const val KEY_SOUNDBOX_ACTIVE = "soundbox_active"
        const val KEY_AUTO_MAX_VOLUME = "auto_max_volume"
        const val KEY_BUSINESS_NAME = "business_name"
        const val KEY_BACKEND_URL = "backend_url"
        const val KEY_MERCHANT_ID = "merchant_id"
        const val KEY_AUTH_TOKEN = "auth_token"
        const val KEY_DEVICE_ROLE = "device_role"
        const val KEY_DEVICE_NAME = "device_name"
        const val KEY_DEVICE_ID = "device_id"
        const val KEY_BRANCH_NOTE = "branch_note"
        const val KEY_QR_ROSTER = "qr_roster"
        const val KEY_SPEECH_RATE = "speech_rate"
        const val KEY_VOICE_NAME = "voice_name"
        const val KEY_VOICE_PROFILE_ID = "voice_profile_id"
        const val KEY_VOICE_GENDER = "voice_gender"
        const val KEY_VOICE_FALLBACK_PITCH = "voice_fallback_pitch"
        const val KEY_VOICE_VARIANT_INDEX = "voice_variant_index"
        const val KEY_SPEECH_PITCH = "speech_pitch"
        const val KEY_PLAY_CHIME = "play_chime"
        const val KEY_ANNOUNCE_APP_NAME = "announce_app_name"
        const val KEY_ANNOUNCE_PAYER_NAME = "announce_payer_name"
        const val KEY_PENDING_FCM_TOKEN = "pending_fcm_token"
        const val KEY_UPLOADED_FCM_SIG = "uploaded_fcm_sig"

        data class NativeBackendConfig(
            val backendUrl: String,
            val merchantId: String,
            val authToken: String,
            val role: String,
            val deviceName: String,
            val deviceId: String
        )

        data class NativeAudioPrefs(
            val langTag: String,
            val rate: Float,
            val pitch: Float,
            val playChime: Boolean,
            val announceAppName: Boolean,
            val announcePayerName: Boolean
        )

        fun getBackendConfig(context: Context): NativeBackendConfig {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            return NativeBackendConfig(
                backendUrl = prefs.getString(KEY_BACKEND_URL, "") ?: "",
                merchantId = prefs.getString(KEY_MERCHANT_ID, "") ?: "",
                authToken = prefs.getString(KEY_AUTH_TOKEN, "") ?: "",
                role = prefs.getString(KEY_DEVICE_ROLE, "owner") ?: "owner",
                deviceName = prefs.getString(KEY_DEVICE_NAME, "Counter Android") ?: "Counter Android",
                deviceId = prefs.getString(KEY_DEVICE_ID, "") ?: ""
            )
        }

        fun getAudioPrefs(context: Context): NativeAudioPrefs {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            return NativeAudioPrefs(
                langTag = prefs.getString(KEY_VOICE_LANG, "hi-IN") ?: "hi-IN",
                rate = prefs.getFloat(KEY_SPEECH_RATE, 0.95f),
                pitch = prefs.getFloat(KEY_SPEECH_PITCH, 1.0f),
                playChime = prefs.getBoolean(KEY_PLAY_CHIME, true),
                announceAppName = prefs.getBoolean(KEY_ANNOUNCE_APP_NAME, true),
                announcePayerName = prefs.getBoolean(KEY_ANNOUNCE_PAYER_NAME, false)
            )
        }

        fun isSoundboxActive(context: Context): Boolean {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            return prefs.getBoolean(KEY_SOUNDBOX_ACTIVE, true)
        }

        data class NativeQrRosterEntry(
            val merchantId: String,
            val vpa: String,
            val businessName: String,
            val branchNote: String,
            val authToken: String,
            val linkedAccountLast4: String = "",
            val preferredPackages: List<String> = emptyList()
        )

        fun getQrRoster(context: Context): List<NativeQrRosterEntry> {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val raw = prefs.getString(KEY_QR_ROSTER, "[]") ?: "[]"
            val arr = try { JSONArray(raw) } catch (_: Exception) { return emptyList() }
            val result = mutableListOf<NativeQrRosterEntry>()
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                val vpa = obj.optString("vpa", "").trim()
                if (!vpa.contains("@")) continue
                val pkgArr = obj.optJSONArray("preferredPackages") ?: obj.optJSONArray("qrAllowedPackages")
                val pkgs = mutableListOf<String>()
                if (pkgArr != null) {
                    for (j in 0 until pkgArr.length()) {
                        val p = pkgArr.optString(j, "").trim().lowercase(Locale.ROOT)
                        if (p.isNotEmpty()) pkgs.add(p)
                    }
                }
                result.add(
                    NativeQrRosterEntry(
                        merchantId = obj.optString("merchantId", "").trim(),
                        vpa = vpa,
                        businessName = obj.optString("businessName", "").trim(),
                        branchNote = obj.optString("branchNote", "").trim(),
                        authToken = obj.optString("authToken", "").trim(),
                        linkedAccountLast4 = obj.optString("linkedAccountLast4", "")
                            .filter { it.isDigit() }
                            .takeLast(4),
                        preferredPackages = pkgs.distinct()
                    )
                )
            }
            return result
        }

        fun applyAssignedMerchantConfig(
            context: Context,
            merchantId: String,
            authToken: String,
            branchNote: String,
            businessName: String = ""
        ) {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val prevMerchant = (prefs.getString(KEY_MERCHANT_ID, "") ?: "").trim()
            val editor = prefs.edit()
            if (merchantId.isNotBlank()) {
                editor.putString(KEY_MERCHANT_ID, merchantId.trim())
                if (merchantId.trim() != prevMerchant) {
                    editor.remove(KEY_UPLOADED_FCM_SIG)
                }
            }
            if (authToken.isNotBlank()) {
                editor.putString(KEY_AUTH_TOKEN, authToken.trim())
            }
            if (businessName.isNotBlank()) {
                editor.putString(KEY_BUSINESS_NAME, businessName.trim())
            }
            editor.putString(KEY_BRANCH_NOTE, branchNote.trim())
            editor.commit()
            if (merchantId.isNotBlank() && merchantId.trim() != prevMerchant) {
                Thread { uploadFcmTokenIfNeededSync(context) }.start()
            }
        }

        fun handleFcmTokenRefresh(context: Context, token: String) {
            val cleanToken = token.trim()
            if (cleanToken.isEmpty()) return
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val prev = prefs.getString(KEY_PENDING_FCM_TOKEN, "") ?: ""
            val editor = prefs.edit().putString(KEY_PENDING_FCM_TOKEN, cleanToken)
            if (prev != cleanToken) {
                editor.remove(KEY_UPLOADED_FCM_SIG)
            }
            editor.apply()
            emitFcmTokenRefreshed(cleanToken)
            Thread { uploadFcmTokenIfNeededSync(context, cleanToken) }.start()
        }

        fun uploadFcmTokenIfNeededSync(context: Context, explicitToken: String? = null) {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val token = (explicitToken ?: prefs.getString(KEY_PENDING_FCM_TOKEN, "") ?: "").trim()
            if (token.isEmpty()) return
            val cfg = getBackendConfig(context)
            val cleanBase = cfg.backendUrl.trim().trimEnd('/')
            val cleanMerchant = cfg.merchantId.trim()
            if (cleanBase.isBlank() || cleanMerchant.isBlank() || cleanMerchant.startsWith("local_") || cfg.authToken.isBlank()) {
                return
            }
            val sig = "\${cleanBase}|\${cleanMerchant}|\${cfg.deviceId}|\${token}"
            if ((prefs.getString(KEY_UPLOADED_FCM_SIG, "") ?: "") == sig) {
                return
            }
            var conn: HttpURLConnection? = null
            try {
                val url = URL("\${cleanBase}/api/devices/push-token")
                conn = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = 12000
                    readTimeout = 12000
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json")
                    setRequestProperty("Authorization", "Bearer " + cfg.authToken)
                }
                val payload = JSONObject().apply {
                    put("merchantId", cleanMerchant)
                    put("token", token)
                    put("deviceName", "\${cfg.deviceName} (FCM)")
                    if (cfg.deviceId.isNotBlank()) {
                        put("deviceId", cfg.deviceId)
                    }
                }.toString()
                OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
                    writer.write(payload)
                    writer.flush()
                }
                if (conn.responseCode in 200..299) {
                    prefs.edit().putString(KEY_UPLOADED_FCM_SIG, sig).apply()
                }
            } catch (_: Exception) {
            } finally {
                conn?.disconnect()
            }
        }

        fun refreshCashierAssignmentSync(context: Context): String {
            val cfg = getBackendConfig(context)
            if (cfg.role != "cashier") return ""
            val cleanBase = cfg.backendUrl.trim().trimEnd('/')
            if (cleanBase.isBlank() || cfg.authToken.isBlank()) return ""
            var conn: HttpURLConnection? = null
            return try {
                val qs = if (cfg.deviceId.isNotBlank()) "?deviceId=" + Uri.encode(cfg.deviceId) else ""
                val url = URL("\${cleanBase}/api/cashier/assignment\${qs}")
                conn = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = 12000
                    readTimeout = 12000
                    setRequestProperty("Authorization", "Bearer " + cfg.authToken)
                }
                if (conn.responseCode !in 200..299) {
                    return ""
                }
                val body = BufferedReader(InputStreamReader(conn.inputStream, Charsets.UTF_8)).use { it.readText() }
                val root = JSONObject(body)
                val merchant = root.optJSONObject("merchant") ?: return ""
                val nextMerchantId = merchant.optString("merchantId", "").trim()
                val nextToken = root.optString("token", "").trim()
                val nextBranch = merchant.optString("branchNote", "").trim()
                val nextBusiness = merchant.optString("businessName", "").trim()
                if (nextMerchantId.isNotBlank()) {
                    applyAssignedMerchantConfig(
                        context = context,
                        merchantId = nextMerchantId,
                        authToken = nextToken,
                        branchNote = nextBranch,
                        businessName = nextBusiness
                    )
                    emitDeviceAssignedQr(body)
                }
                nextMerchantId
            } catch (_: Exception) {
                ""
            } finally {
                conn?.disconnect()
            }
        }

        fun getBranchNote(context: Context): String {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            return (prefs.getString(KEY_BRANCH_NOTE, "") ?: "").trim()
        }

        fun isAutoMaxVolumeEnabled(context: Context): Boolean {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            return prefs.getBoolean(KEY_AUTO_MAX_VOLUME, true)
        }

        fun isUniversalListenAllApps(context: Context): Boolean {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            return prefs.getBoolean(KEY_UNIVERSAL_LISTEN, false)
        }

        fun isSmsSourcePackage(context: Context, pkg: String): Boolean {
            val cleanPkg = pkg.trim().lowercase(Locale.ROOT)
            if (cleanPkg.isEmpty()) return false
            if (UpiTextParser.isSmsPackage(cleanPkg)) return true
            if (UpiTextParser.isKnownUpiAppPackage(cleanPkg)) return false
            val defaultSms = try {
                Telephony.Sms.getDefaultSmsPackage(context)?.trim()?.lowercase(Locale.ROOT).orEmpty()
            } catch (_: Throwable) {
                ""
            }
            return defaultSms.isNotEmpty() && cleanPkg == defaultSms
        }

        fun isPackageAllowedForAlerts(context: Context, pkg: String): Boolean {
            val cleanPkg = pkg.trim().lowercase(Locale.ROOT)
            if (cleanPkg.isEmpty()) return false
            if (isUniversalListenAllApps(context)) return true
            val watched = getWatchedPackages(context).map { it.trim().lowercase(Locale.ROOT) }.toSet()
            if (cleanPkg == "sms.bank") {
                return watched.contains("sms.bank") || watched.any { isSmsSourcePackage(context, it) }
            }
            return watched.contains(cleanPkg)
        }

        fun shouldCoalesceSmsForPlatformApps(context: Context): Boolean {
            if (isUniversalListenAllApps(context)) return true
            val watched = getWatchedPackages(context)
            return watched.any { pkg ->
                val clean = pkg.trim()
                clean.isNotEmpty() && !isSmsSourcePackage(context, clean)
            }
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
            return prefs.getString(KEY_VOICE_LANG, "hi-IN") ?: "hi-IN"
        }

        fun getVoiceName(context: Context): String? {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            return prefs.getString(KEY_VOICE_NAME, null)?.takeIf { it.isNotBlank() }
        }

        fun getVoiceGender(context: Context): String? {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            return prefs.getString(KEY_VOICE_GENDER, null)?.takeIf { it.isNotBlank() }
        }

        fun getVoiceFallbackPitch(context: Context): Float {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            return prefs.getFloat(KEY_VOICE_FALLBACK_PITCH, -1f)
        }

        fun getVoiceVariantIndex(context: Context): Int {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            return prefs.getInt(KEY_VOICE_VARIANT_INDEX, 0).coerceAtLeast(0)
        }

        fun emitNotification(
            packageName: String,
            title: String,
            body: String,
            alreadyAnnounced: Boolean = false,
            utr: String = "",
            hasExplicitUtr: Boolean = false,
            nativeUploading: Boolean = false,
            appLabel: String = ""
        ) {
            val ctx = activeContext ?: return
            if (!ctx.hasActiveReactInstance()) return

            val payload = Arguments.createMap().apply {
                putString("packageName", packageName)
                putString("title", title)
                putString("body", body)
                putBoolean("alreadyAnnounced", alreadyAnnounced)
                putString("utr", utr)
                putBoolean("hasExplicitUtr", hasExplicitUtr)
                putBoolean("nativeUploading", nativeUploading)
                putString("appLabel", appLabel)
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

        fun emitVolumeChanged(percent: Int) {
            val ctx = activeContext ?: return
            if (!ctx.hasActiveReactInstance()) return
            val map = Arguments.createMap().apply {
                putInt("percent", percent)
            }
            ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                .emit("onSoundboxVolumeChanged", map)
        }

        fun emitWsStateChanged(state: String) {
            val ctx = activeContext ?: return
            if (!ctx.hasActiveReactInstance()) return
            val map = Arguments.createMap().apply {
                putString("state", state)
            }
            ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                .emit("onSoundboxWsStateChanged", map)
        }

        fun emitRemotePayment(txJson: String, alreadyAnnounced: Boolean) {
            val ctx = activeContext ?: return
            if (!ctx.hasActiveReactInstance()) return
            val map = Arguments.createMap().apply {
                putString("transactionJson", txJson)
                putBoolean("alreadyAnnounced", alreadyAnnounced)
            }
            ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                .emit("onRemotePaymentReceived", map)
        }

        fun emitDevicePresence(devicesJson: String) {
            val ctx = activeContext ?: return
            if (!ctx.hasActiveReactInstance()) return
            val map = Arguments.createMap().apply {
                putString("devicesJson", devicesJson)
            }
            ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                .emit("onSoundboxDevicePresence", map)
        }

        fun emitDeviceRevoked() {
            val ctx = activeContext ?: return
            if (!ctx.hasActiveReactInstance()) return
            ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                .emit("onSoundboxDeviceRevoked", Arguments.createMap())
        }

        fun emitDeviceAssignedQr(payloadJson: String) {
            val ctx = activeContext ?: return
            if (!ctx.hasActiveReactInstance()) return
            val map = Arguments.createMap().apply {
                putString("payloadJson", payloadJson)
            }
            ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                .emit("onSoundboxDeviceAssignedQr", map)
        }

        fun emitDeviceSettingsUpdated(payloadJson: String) {
            val ctx = activeContext ?: return
            if (!ctx.hasActiveReactInstance()) return
            val map = Arguments.createMap().apply {
                putString("payloadJson", payloadJson)
            }
            ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                .emit("onSoundboxDeviceSettingsUpdated", map)
        }

        fun emitFcmTokenRefreshed(token: String) {
            val ctx = activeContext ?: return
            if (!ctx.hasActiveReactInstance()) return
            val map = Arguments.createMap().apply {
                putString("token", token)
            }
            ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                .emit("onSoundboxFcmTokenRefreshed", map)
        }
    }
}
`;
}

function buildPackageKt(packageName) {
    return `package ${escapeKotlinPackage(packageName)}.soundbox

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class UpiNotificationPackage : ReactPackage {
    @Deprecated("Deprecated in ReactPackage")
    override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> {
        return listOf(UpiNotificationModule(reactContext))
    }

    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> {
        return emptyList()
    }
}
`;
}

function buildFirebaseMessagingServiceKt(packageName) {
  return `package ${escapeKotlinPackage(packageName)}.soundbox

import android.content.Context
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import org.json.JSONArray
import org.json.JSONObject

class SoundboxFirebaseMessagingService : FirebaseMessagingService() {

    override fun onNewToken(token: String) {
        UpiNotificationModule.handleFcmTokenRefresh(applicationContext, token)
    }

    private fun extractRemotePaymentJson(data: Map<String, String>): JSONObject? {
        if (data.isEmpty()) return null
        val bodyObj = data["body"]?.trim()?.takeIf { it.startsWith("{") }?.let {
            try { JSONObject(it) } catch (_: Exception) { null }
        }
        val txObj = data["transaction"]?.trim()?.takeIf { it.startsWith("{") }?.let {
            try { JSONObject(it) } catch (_: Exception) { null }
        } ?: bodyObj?.optJSONObject("transaction")

        val type = (data["type"] ?: bodyObj?.optString("type", "") ?: "").trim()
        if (type != "PAYMENT_RECEIVED") {
            return null
        }

        val merged = JSONObject()
        bodyObj?.let { b ->
            val keys = b.keys()
            while (keys.hasNext()) {
                val k = keys.next()
                merged.put(k, b.opt(k))
            }
        }
        txObj?.let { t ->
            val keys = t.keys()
            while (keys.hasNext()) {
                val k = keys.next()
                merged.put(k, t.opt(k))
            }
        }
        for ((k, v) in data) {
            if (k != "transaction" && k != "body" && v.isNotBlank()) {
                merged.put(k, v)
            }
        }
        val amount = merged.optDouble("amount", Double.NaN).let { parsed ->
            if (parsed.isFinite()) parsed else merged.optString("amount", "").toDoubleOrNull() ?: Double.NaN
        }
        if (!amount.isFinite() || amount <= 0.0) return null
        merged.put("amount", amount)
        return merged
    }

    override fun onMessageReceived(remoteMessage: RemoteMessage) {
        val payload = extractRemotePaymentJson(remoteMessage.data) ?: return
        val amount = payload.optDouble("amount", 0.0)
        if (!amount.isFinite() || amount <= 0.0) return

        val incomingMerchantId = payload.optString("merchantId", "").trim()
        var cfg = UpiNotificationModule.getBackendConfig(applicationContext)
        var activeMerchantId = cfg.merchantId.trim()
        var matchedRosterBranch = ""
        if (incomingMerchantId.isNotEmpty() && activeMerchantId.isNotEmpty() && incomingMerchantId != activeMerchantId) {
            if (cfg.role == "cashier") {
                val syncedMerchantId = UpiNotificationModule.refreshCashierAssignmentSync(applicationContext)
                if (syncedMerchantId != incomingMerchantId) {
                    return
                }
                cfg = UpiNotificationModule.getBackendConfig(applicationContext)
                activeMerchantId = cfg.merchantId.trim()
            } else {
                val rosterMatch = UpiNotificationModule.getQrRoster(applicationContext).firstOrNull {
                    it.merchantId.isNotEmpty() && it.merchantId == incomingMerchantId
                } ?: return
                matchedRosterBranch = rosterMatch.branchNote
            }
        }

        val resolvedMerchantId = incomingMerchantId.ifBlank { activeMerchantId }
        val resolvedBranchNote = payload.optString("branchNote", "").trim().ifBlank {
            if (matchedRosterBranch.isNotBlank()) matchedRosterBranch
            else if (resolvedMerchantId == activeMerchantId) UpiNotificationModule.getBranchNote(applicationContext)
            else ""
        }

        val appName = payload.optString("appName", "UPI").ifBlank { "UPI" }
        val payerName = payload.optString("payerName", "Customer").ifBlank { "Customer" }
        val utr = payload.optString("utr", "").trim()
        val txId = payload.optString("txId", "").ifBlank { payload.optString("id", "") }.trim()

        val isNewLocally = UpiNotificationListenerService.markRemoteCreditIfNew(
            context = applicationContext,
            txId = txId,
            utr = utr,
            amount = amount,
            appName = appName,
            payerName = payerName
        )
        if (!isNewLocally) return

        val soundboxActive = UpiNotificationModule.isSoundboxActive(applicationContext)
        val audioPrefs = UpiNotificationModule.getAudioPrefs(applicationContext)

        if (soundboxActive) {
            val localizedSpeech = VoiceTemplates.buildAnnouncement(
                amount = amount,
                appName = appName,
                langTag = audioPrefs.langTag,
                payerName = payerName,
                announceAppName = audioPrefs.announceAppName,
                announcePayerName = audioPrefs.announcePayerName
            )
            val englishFallback = VoiceTemplates.buildAnnouncement(
                amount = amount,
                appName = appName,
                langTag = "en-IN",
                payerName = payerName,
                announceAppName = audioPrefs.announceAppName,
                announcePayerName = audioPrefs.announcePayerName
            )
            SoundboxAudioPlayer.speak(
                context = applicationContext,
                text = localizedSpeech,
                fallbackEnglishText = englishFallback,
                langTag = audioPrefs.langTag,
                rate = audioPrefs.rate,
                pitch = audioPrefs.pitch,
                playChime = audioPrefs.playChime
            )
        }

        UpiNotificationListenerService.appendDiagnosticLog(
            context = applicationContext,
            pkg = "fcm.push",
            preview = "₹\$amount via \$appName from \$payerName",
            outcome = if (soundboxActive) "FCM background spoken ₹\$amount (\$appName)" else "FCM received muted ₹\$amount"
        )

        val resolvedTxId = txId.ifBlank { "fcm_\${utr.ifBlank { System.currentTimeMillis().toString() }}" }
        val txJson = JSONObject().apply {
            put("id", resolvedTxId)
            put("merchantId", resolvedMerchantId)
            put("amount", amount)
            put("currency", "INR")
            put("payerName", payerName)
            put("payerVpa", "")
            put("appName", appName)
            put("source", "fcm-push")
            put("utr", utr)
            if (resolvedBranchNote.isNotBlank()) {
                put("branchNote", resolvedBranchNote)
            }
            put("rawText", "Cloud push payment ₹\$amount")
        }

        if (UpiNotificationModule.hasActiveBridge()) {
            UpiNotificationModule.emitRemotePayment(
                txJson = txJson.toString(),
                alreadyAnnounced = soundboxActive
            )
        } else {
            val prefs = getSharedPreferences(
                UpiNotificationListenerService.PREFS_NAME,
                Context.MODE_PRIVATE
            )
            val existingRaw = prefs.getString(UpiNotificationListenerService.KEY_PENDING_TX, "[]") ?: "[]"
            val arr = try { JSONArray(existingRaw) } catch (_: Exception) { JSONArray() }
            arr.put(JSONObject().apply {
                if (resolvedTxId.isNotBlank()) {
                    put("id", resolvedTxId)
                }
                if (resolvedMerchantId.isNotBlank()) {
                    put("merchantId", resolvedMerchantId)
                }
                if (resolvedBranchNote.isNotBlank()) {
                    put("branchNote", resolvedBranchNote)
                }
                put("amount", amount)
                put("payerName", payerName)
                put("payerVpa", "")
                put("appName", appName)
                put("utr", utr)
                put("rawText", "Cloud push payment ₹\$amount")
                put("source", "fcm-push")
                put("createdAt", System.currentTimeMillis())
            })
            prefs.edit().putString(UpiNotificationListenerService.KEY_PENDING_TX, arr.toString()).apply()
        }

        SoundboxForegroundService.pokeSyncIfRunning(applicationContext)
    }
}
`;
}

const NOTIFICATION_ICON_XML = `<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="24"
    android:viewportHeight="24"
    android:tint="#FFFFFF">
    <path
        android:fillColor="#FFFFFF"
        android:pathData="M3,9v6h4l5,5V4L7,9H3zM16.5,12c0,-1.77 -1.02,-3.29 -2.5,-4.03v8.05c1.48,-0.73 2.5,-2.25 2.5,-4.02zM14,3.23v2.06c2.89,0.86 5,3.54 5,6.71s-2.11,5.85 -5,6.71v2.06c4.01,-0.91 7,-4.49 7,-8.77s-2.99,-7.86 -7,-8.77z" />
</vector>
`;

module.exports = function withUpiNotificationListener(config) {
    const androidPackage = config.android?.package || 'in.bolpaisa.app';

    // 1. Add Services, Receivers, TTS query & permissions to AndroidManifest.xml
    config = withAndroidManifest(config, (mod) => {
        const manifest = mod.modResults.manifest;
        manifest.$ = manifest.$ || {};
        manifest.$['xmlns:tools'] =
            manifest.$['xmlns:tools'] || 'http://schemas.android.com/tools';
        manifest['uses-permission'] = (manifest['uses-permission'] || []).filter(
            (p) => p.$?.['android:name'] !== 'android.permission.POST_NOTIFICATIONS'
        );
        manifest['uses-permission'].push({
            $: {
                'android:name': 'android.permission.POST_NOTIFICATIONS',
                'tools:node': 'remove',
            },
        });
        const requiredPerms = [
            'android.permission.ACCESS_NETWORK_STATE',
            'android.permission.FOREGROUND_SERVICE',
            'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
            'android.permission.WAKE_LOCK',
            'android.permission.RECEIVE_BOOT_COMPLETED',
            'android.permission.ACCESS_NOTIFICATION_POLICY',
        ];
        for (const perm of requiredPerms) {
            if (!manifest['uses-permission'].some((p) => p.$?.['android:name'] === perm)) {
                manifest['uses-permission'].push({ $: { 'android:name': perm } });
            }
        }

        manifest.queries = manifest.queries || [];
        const ensureQueryIntent = (intentObj) => {
            if (manifest.queries.length > 0) {
                manifest.queries[0].intent = manifest.queries[0].intent || [];
                manifest.queries[0].intent.push(intentObj);
            } else {
                manifest.queries.push({ intent: [intentObj] });
            }
        };

        const hasTtsQuery = manifest.queries.some((q) =>
            (q.intent || []).some((i) =>
                (i.action || []).some((a) => a.$?.['android:name'] === 'android.intent.action.TTS_SERVICE')
            )
        );
        if (!hasTtsQuery) {
            ensureQueryIntent({
                action: [{ $: { 'android:name': 'android.intent.action.TTS_SERVICE' } }],
            });
        }

        const hasUpiQuery = manifest.queries.some((q) =>
            (q.intent || []).some((i) =>
                (i.data || []).some((d) => d.$?.['android:scheme'] === 'upi')
            )
        );
        if (!hasUpiQuery) {
            ensureQueryIntent({
                action: [{ $: { 'android:name': 'android.intent.action.VIEW' } }],
                data: [{ $: { 'android:scheme': 'upi' } }],
            });
        }

        const hasSmsQuery = manifest.queries.some((q) =>
            (q.intent || []).some((i) =>
                (i.data || []).some((d) => d.$?.['android:scheme'] === 'smsto')
            )
        );
        if (!hasSmsQuery) {
            ensureQueryIntent({
                action: [{ $: { 'android:name': 'android.intent.action.SENDTO' } }],
                data: [{ $: { 'android:scheme': 'smsto' } }],
            });
        }

        const queryPackages = [
            'com.google.android.apps.nbu.paisa.user',
            'com.google.android.apps.nbu.paisa.merchant',
            'com.phonepe.app',
            'com.phonepe.app.business',
            'net.one97.paytm',
            'com.paytm.business',
            'com.bharatpe.merchant',
            'com.bharatpe.app',
            'com.postpe.app',
            'in.org.npci.upiapp',
            'in.amazon.mShop.android.shopping',
            'com.amazon.mShop.android.shopping',
            'com.dreamplug.androidapp',
            'com.whatsapp',
            'com.naviapp',
            'money.super.payments',
            'com.mobikwik_new',
            'com.myairtelapp',
            'com.jio.myjio',
            'com.freecharge.android',
            'com.fampay.in',
            'com.flipkart.android',
            'com.whizdm.moneyview.loans',
            'com.csam.icici.bank.imobile',
            'com.snapwork.hdfc',
            'com.hdfcbank.payzapp',
            'com.sbi.lotusintouch',
            'com.sbi.upi',
            'com.axis.mobile',
            'com.kotak.bank.mobile',
            'com.kotak811mobilebankingapp.instantsavingsupiscanandpayrecharge',
            'com.msf.kbank.mobile',
        ];
        const queriesBlock = manifest.queries[0] || {};
        if (!manifest.queries[0]) {
            manifest.queries.push(queriesBlock);
        }
        queriesBlock.package = queriesBlock.package || [];
        for (const pkgName of queryPackages) {
            const exists = manifest.queries.some((q) =>
                (q.package || []).some((p) => p.$?.['android:name'] === pkgName)
            );
            if (!exists) {
                queriesBlock.package.push({ $: { 'android:name': pkgName } });
            }
        }

        const app = manifest.application?.[0];
        if (app) {
            app.$ = app.$ || {};
            app.$['android:allowBackup'] = 'false';
            app.$['android:fullBackupContent'] = 'false';
            app.service = app.service || [];
            app.receiver = app.receiver || [];

            const listenerServiceName = `${androidPackage}.soundbox.UpiNotificationListenerService`;
            if (!app.service.some((s) => s.$?.['android:name'] === listenerServiceName)) {
                app.service.push({
                    $: {
                        'android:name': listenerServiceName,
                        'android:label': 'BOL PAISA UPI Listener',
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

            const fcmServiceName = `${androidPackage}.soundbox.SoundboxFirebaseMessagingService`;
            if (!app.service.some((s) => s.$?.['android:name'] === fcmServiceName)) {
                app.service.push({
                    $: {
                        'android:name': fcmServiceName,
                        'android:exported': 'false',
                    },
                    'intent-filter': [
                        {
                            $: { 'android:priority': '100' },
                            action: [
                                {
                                    $: { 'android:name': 'com.google.firebase.MESSAGING_EVENT' },
                                },
                            ],
                        },
                    ],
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

    // 1b. Expose Firebase Messaging to :app so SoundboxFirebaseMessagingService compiles cleanly
    config = withAppBuildGradle(config, (mod) => {
        if (
            mod.modResults.contents &&
            !mod.modResults.contents.includes('com.google.firebase:firebase-messaging')
        ) {
            mod.modResults.contents = mod.modResults.contents.replace(
                /dependencies\s*\{/,
                'dependencies {\n    implementation("com.google.firebase:firebase-messaging:25.0.1")'
            );
        }
        return mod;
    });

    // 2. Write Kotlin native files, notification icon drawable, and copy res/raw/soundbox_chime.wav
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
                path.join(targetDir, 'SoundboxAudioPlayer.kt'),
                buildSoundboxAudioPlayerKt(androidPackage),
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
            fs.writeFileSync(
                path.join(targetDir, 'SoundboxFirebaseMessagingService.kt'),
                buildFirebaseMessagingServiceKt(androidPackage),
                'utf8'
            );

            const drawableDir = path.join(
                mod.modRequest.platformProjectRoot,
                'app',
                'src',
                'main',
                'res',
                'drawable'
            );
            fs.mkdirSync(drawableDir, { recursive: true });
            fs.writeFileSync(
                path.join(drawableDir, 'ic_soundbox_notification.xml'),
                NOTIFICATION_ICON_XML,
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

            const proguardPath = path.join(
                mod.modRequest.platformProjectRoot,
                'app',
                'proguard-rules.pro'
            );
            if (fs.existsSync(proguardPath)) {
                const currentProguard = fs.readFileSync(proguardPath, 'utf8');
                if (!currentProguard.includes('com.razorpay.**')) {
                    const razorpayRules = `\n# Razorpay Android SDK\n-keepattributes *Annotation*\n-dontwarn com.razorpay.**\n-keep class com.razorpay.** {*;}\n-optimizations !method/inlining/\n-keepclasseswithmembers class * {\n    public void onPayment*(...);\n}\n`;
                    fs.writeFileSync(proguardPath, `${currentProguard.trimEnd()}\n${razorpayRules}`, 'utf8');
                }
            }
            return mod;
        },
    ]);

    // 3. Register UpiNotificationPackage in MainApplication.kt
    config = withMainApplication(config, (mod) => {
        let contents = mod.modResults.contents;
        const importLine = `import ${escapeKotlinPackage(androidPackage)}.soundbox.UpiNotificationPackage`;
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
