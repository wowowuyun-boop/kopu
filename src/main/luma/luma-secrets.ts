import { redactSecretLike } from '../../shared/crash-reporting/crash-report-redaction'

const SECRET =
  /(密码|口令|密钥|私钥|验证码|助记词|安全码|支付码|password|passwd|passcode|secret|token|api[\s_-]?key|cvv)(\s*(是|为|[:：=])\s*[^\s，。]*[\x21-\x7e]{3,}|\s*[\x21-\x7e]{4,})|\b\d{15,19}\b|-----BEGIN/i

/** Something no Bot writes down, whoever asks. */
export function looksSecret(text: string): boolean {
  return SECRET.test(text) || redactSecretLike(text) !== text
}
