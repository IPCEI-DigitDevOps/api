/**
 * Central log redaction policy.
 *
 * Every log line passes through `redactLogLine` right before it is written, so
 * a value is hidden wherever it appears: body, headers, errors, nested objects,
 * child logger bindings, URLs or plain message text.
 *
 * To hide a new field, add its name to one of the lists below. Names are
 * compared lowercase without separators: access_token, accessToken and
 * ACCESS-TOKEN are all "accesstoken".
 */
const CENSOR = '***'

/** Hides every key that IS or ENDS WITH one of these names. */
const SENSITIVE_SUFFIXES = [
  // Credentials and anything that grants access
  'password',
  'passwd',
  'passphrase',
  'secret',
  'token',
  'authorization',
  'cookie',
  'cookies',
  'apikey',
  'privatekey',
  'accesskey',
  'credentials',
  'sessionid',
  'otpcode',
  'invitationcode',
  'verificationcode',
  // Personal data
  'firstname',
  'middlename',
  'lastname',
  'surname',
  'fullname',
  'givenname',
  'familyname',
  'contactname',
  'displayname',
  'username',
  'phone',
  'phonenumber',
  'mobile',
  'birthdate',
  'dateofbirth',
  'personalcode',
  'nationalid',
  'passportnumber',
  'streetaddress',
  'postaladdress',
  'iban',
  'cardnumber',
  'fingerprint',
]

/** Hides only exact key names: too short or too generic to match as a suffix. */
const SENSITIVE_KEYS = new Set([
  'pwd',
  'otp',
  'pin',
  'cvv',
  'jwt',
  'sid',
  'salt',
  'hash',
  // User-written or rendered content, which can contain anything
  'file',
  'comment',
  'comments',
  'htmlpayload',
  'csspayload',
  'subjectpayload',
  'contenthtml',
  'htmlcontent',
  // Service instances holding client secrets and admin tokens
  'keycloakadminservice',
  'keycloakauthservice',
])

const normalizeKey = (key: string): string =>
  key.toLowerCase().replace(/[^a-z0-9]/g, '')

const isSensitiveKey = (key: string): boolean => {
  const name = normalizeKey(key)
  return (
    SENSITIVE_KEYS.has(name) ||
    SENSITIVE_SUFFIXES.some(suffix => name.endsWith(suffix))
  )
}

/** The email domain is kept: it helps with delivery problems. */
const isEmailKey = (key: string): boolean =>
  /email(address)?$/.test(normalizeKey(key))

// Quantifiers are bounded on purpose: log text can be attacker-controlled.
const JWT = /\beyJ[\w-]+\.[\w-]+(?:\.[\w-]*)*/g
const AUTH_SCHEME = /\b(Bearer|Basic)\s+[\w.~+/=-]{16,}/gi
const URL_CREDENTIALS = /:\/\/[^\s/@:]{0,256}:[^\s/@]{1,256}@/g
const URL_KEY_PARAM = /([?&](?:key|code|sig|signature)=)[^&\s"']+/gi
const EMAIL =
  /[^\s@"'`<>()[\]{},;:=&?/\\]{1,64}(@|%40)((?:[\p{L}\d-]{1,63}\.){1,8}\p{L}{2,24})/giu
const QUOTED_USERNAME = /\b(user ?name) '[^']*'/gi
const PG_KEY_DETAIL =
  /Key \(([^()]{1,200})\)=\((.{1,500}?)\)(?= (?:already|is|conflicts))/g
const PG_ROW_DETAIL = /(Failing row contains \().*/gs

const PAIR_KEY = /(?<![\w.-])([\w.-]{1,64})(?:\\*["'])?\s{0,4}([=:])\s{0,4}/g
const QUOTED_VALUE =
  /"(?:\\.|[^"\\])*"?|'(?:\\.|[^'\\])*'?|\\+["'][^"']*["']?/sy
const BARE_VALUE = /[^&\s,;"'<>)}\]]+/y

/** Hides `password=x`, `password: 'x'` and `"password":"x"` inside plain text. */
const redactPairs = (text: string): string => {
  let result = ''
  let copiedTo = 0
  PAIR_KEY.lastIndex = 0

  for (let pair = PAIR_KEY.exec(text); pair; pair = PAIR_KEY.exec(text)) {
    const [, key, separator] = pair
    if (!isSensitiveKey(key)) continue

    const start = PAIR_KEY.lastIndex
    // Unquoted text after ":" is usually prose ("invalid token: expired").
    const patterns =
      separator === '=' ? [QUOTED_VALUE, BARE_VALUE] : [QUOTED_VALUE]
    for (const pattern of patterns) {
      pattern.lastIndex = start
      if (pattern.test(text)) {
        result += text.slice(copiedTo, start) + CENSOR
        copiedTo = pattern.lastIndex
        PAIR_KEY.lastIndex = copiedTo
        break
      }
    }
  }

  return result + text.slice(copiedTo)
}

export const redactText = (text: string): string =>
  redactPairs(
    text
      .replace(JWT, CENSOR)
      .replace(AUTH_SCHEME, `$1 ${CENSOR}`)
      .replace(URL_CREDENTIALS, `://${CENSOR}@`)
      .replace(URL_KEY_PARAM, `$1${CENSOR}`)
      .replace(PG_KEY_DETAIL, (match, columns: string) =>
        columns
          .split(',')
          .some(column => isSensitiveKey(column) || isEmailKey(column))
          ? `Key (${columns})=(${CENSOR})`
          : match,
      )
      .replace(PG_ROW_DETAIL, `$1${CENSOR})`)
      .replace(QUOTED_USERNAME, `$1 '${CENSOR}'`),
  ).replace(EMAIL, `${CENSOR}$1$2`)

const redactString = (text: string): string => {
  // Serialized payloads, e.g. the JSON body of a failed outgoing request
  if (/^\s*[[{]/.test(text)) {
    try {
      return JSON.stringify(redactValue(JSON.parse(text)))
    } catch {
      // Not JSON, treat as plain text
    }
  }
  return redactText(text)
}

const redactEntry = (
  key: string,
  value: unknown,
  parent: Record<string, unknown>,
): unknown => {
  // Keep "missing", "empty" and flags visible: useful and not sensitive
  if (value === null || value === '' || typeof value === 'boolean') return value
  if (isSensitiveKey(key)) return CENSOR
  if (isEmailKey(key)) {
    const masked = typeof value === 'string' ? redactText(value) : CENSOR
    return masked === value ? CENSOR : masked
  }
  // TypeORM query errors carry raw column values next to the SQL text
  if (key === 'parameters' && typeof parent.query === 'string') return CENSOR
  return redactValue(value)
}

export const redactValue = (value: unknown): unknown => {
  if (typeof value === 'string') return redactString(value)
  if (Array.isArray(value)) return value.map(redactValue)
  if (value === null || typeof value !== 'object') return value

  const source = value as Record<string, unknown>
  return Object.fromEntries(
    Object.entries(source).map(([key, entry]) => [
      key,
      redactEntry(key, entry, source),
    ]),
  )
}

/** Pino `streamWrite` hook: receives one serialized JSON log line. */
export const redactLogLine = (line: string): string => {
  try {
    return JSON.stringify(redactValue(JSON.parse(line))) + '\n'
  } catch {
    // Never write a line that could not be checked
    return (
      JSON.stringify({
        level: 50,
        '@timestamp': new Date().toISOString(),
        name: 'platform-api',
        msg: 'Log line dropped: redaction failed',
      }) + '\n'
    )
  }
}
