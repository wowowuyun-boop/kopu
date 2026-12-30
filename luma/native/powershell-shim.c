// First `powershell` on Luma's PATH. Windows PowerShell 5 ignores proxy variables and follows the system proxy,
// so a command an agent runs gets Luma's proxy set first; everything else passes through unchanged.
#include <windows.h>
#include <wchar.h>

#define MAX_LINE 32767
static wchar_t line[MAX_LINE + 1], real_path[MAX_PATH], proxy[256], prefix[1024];

static int is_space(wchar_t c) { return c == L' ' || c == L'\t'; }

/** Past one argument as CommandLineToArgvW reads it; the first has no backslash rule. */
static const wchar_t* past(const wchar_t* at, int first) {
  int quoted = 0;
  while (*at && (quoted || !is_space(*at))) {
    int slashes = 0;
    if (!first) while (*at == L'\\') { slashes++; at++; }
    if (*at == L'"') { if (!(slashes & 1)) quoted = !quoted; at++; }
    else if (*at && (quoted || !is_space(*at))) { if (first || !slashes) at++; }
    else if (!*at) break;
  }
  return at;
}
static const wchar_t* gap(const wchar_t* at) { while (is_space(*at)) at++; return at; }

static int same(const wchar_t* at, size_t size, const wchar_t* word) {
  return wcslen(word) == size && _wcsnicmp(at, word, size) == 0;
}

static const char B64[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
static size_t encode(const unsigned char* in, size_t size, wchar_t* out) {
  size_t n = 0;
  for (size_t i = 0; i < size; i += 3) {
    unsigned v = in[i] << 16 | (i + 1 < size ? in[i + 1] << 8 : 0) | (i + 2 < size ? in[i + 2] : 0);
    out[n++] = B64[v >> 18]; out[n++] = B64[v >> 12 & 63];
    out[n++] = i + 1 < size ? B64[v >> 6 & 63] : L'='; out[n++] = i + 2 < size ? B64[v & 63] : L'=';
  }
  return n;
}

static BOOL WINAPI ignore_ctrl(DWORD type) { (void)type; return TRUE; }

int wmain(void) {
  const wchar_t* cmd = GetCommandLineW();
  UINT size = GetSystemDirectoryW(real_path, MAX_PATH);
  if (!size || size > MAX_PATH - 48) return 1;
  wcscat(real_path, L"\\WindowsPowerShell\\v1.0\\powershell.exe");
  const wchar_t *at = gap(past(cmd, 1)), *insert = NULL, *body = NULL;
  int encoded = 0;
  DWORD have = GetEnvironmentVariableW(L"LUMA_PROXY", proxy, 256);
  // Only a plain loopback address is ever written into a script.
  if (have && have < 256 && wcsspn(proxy, L"htp:/0123456789.") == wcslen(proxy)) {
    _snwprintf(prefix, 1023, L"[Net.WebRequest]::DefaultWebProxy=New-Object Net.WebProxy('%ls',$false,[string[]]@('^https?://(localhost|127\\.0\\.0\\.1|\\[::1\\])'));", proxy);
    for (const wchar_t* arg = at; *arg;) {
      const wchar_t* end = past(arg, 0);
      size_t n = end - arg;
      if (same(arg, n, L"-File") || same(arg, n, L"-f")) break;
      int code = same(arg, n, L"-EncodedCommand") || same(arg, n, L"-enc") || same(arg, n, L"-ec") || same(arg, n, L"-e");
      if (code || same(arg, n, L"-Command") || same(arg, n, L"-c")) {
        body = gap(end); encoded = code; insert = body;
        break;
      }
      arg = gap(end);
    }
  }
  int length = -1;
  if (insert && *insert && encoded) {
    // The prefix is a multiple of three bytes, so its base64 joins the script's own.
    size_t chars = wcslen(prefix);
    while (chars * 2 % 3) prefix[chars++] = L' ';
    prefix[chars] = 0;
    static wchar_t code[4096];
    code[encode((const unsigned char*)prefix, chars * 2, code)] = 0;
    if (*insert == L'"') insert++;
    length = _snwprintf(line, MAX_LINE, L"\"%ls\" %.*ls%ls%ls", real_path, (int)(insert - at), at, code, insert);
  } else if (insert && *insert && !(insert[0] == L'-' && (!insert[1] || is_space(insert[1])))) {
    const wchar_t* script = *insert == L'"' ? insert + 1 : insert;
    const wchar_t* word = script;
    while (is_space(*word) || *word == L'\r' || *word == L'\n') word++;
    // These must open a script; a prefix would break it.
    int opens = !_wcsnicmp(word, L"param", 5) || !_wcsnicmp(word, L"using ", 6) || !_wcsnicmp(word, L"#requires", 9);
    if (!opens) length = _snwprintf(line, MAX_LINE, L"\"%ls\" %.*ls%ls%ls", real_path, (int)(script - at), at, prefix, script);
  }
  if (length < 0) length = _snwprintf(line, MAX_LINE, L"\"%ls\" %ls", real_path, at);
  if (length < 0) return 1;
  HANDLE job = CreateJobObjectW(NULL, NULL);
  JOBOBJECT_EXTENDED_LIMIT_INFORMATION limit = {0};
  limit.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_SILENT_BREAKAWAY_OK;
  SetInformationJobObject(job, JobObjectExtendedLimitInformation, &limit, sizeof limit);
  STARTUPINFOW si;
  PROCESS_INFORMATION pi = {0};
  // Same window, console and handles as this process was given.
  GetStartupInfoW(&si);
  si.lpReserved = NULL; si.cbReserved2 = 0; si.lpReserved2 = NULL;
  // The shell decides about Ctrl+C; a handler, unlike ignoring it, is not passed on to it.
  SetConsoleCtrlHandler(ignore_ctrl, TRUE);
  if (!CreateProcessW(real_path, line, NULL, NULL, TRUE, CREATE_SUSPENDED, NULL, NULL, &si, &pi)) return 1;
  // Stopping this process stops the shell it stands for.
  AssignProcessToJobObject(job, pi.hProcess);
  ResumeThread(pi.hThread);
  WaitForSingleObject(pi.hProcess, INFINITE);
  DWORD code = 1;
  GetExitCodeProcess(pi.hProcess, &code);
  return (int)code;
}
