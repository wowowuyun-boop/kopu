// Luma's `orca` CLI launcher: runs the bundled CLI on Luma.exe as Node.
// Native because cmd.exe mangles multi-line message bodies passed through a .cmd shim.
#include <windows.h>
#include <wchar.h>

static wchar_t root[32768], expected[32768], value[32768], line[32768];

static int fail(const wchar_t* text, int code) {
  DWORD written;
  HANDLE err = GetStdHandle(STD_ERROR_HANDLE);
  char utf8[2048];
  int size = WideCharToMultiByte(CP_UTF8, 0, text, -1, utf8, sizeof utf8, NULL, NULL);
  if (size > 1) WriteFile(err, utf8, size - 1, &written, NULL);
  return code;
}

static const wchar_t* skip_program(const wchar_t* cmd) {
  int quoted = 0;
  for (; *cmd && (quoted || (*cmd != L' ' && *cmd != L'\t')); cmd++)
    if (*cmd == L'"') quoted = !quoted;
  while (*cmd == L' ' || *cmd == L'\t') cmd++;
  return cmd;
}

static BOOL WINAPI ignore_ctrl(DWORD type) { (void)type; return TRUE; }

int wmain(void) {
  DWORD size = GetModuleFileNameW(NULL, root, 32768);
  if (!size || size >= 32768) return fail(L"Luma CLI: cannot locate launcher\n", 1);
  for (int up = 0; up < 2; up++) {
    wchar_t* slash = wcsrchr(root, L'\\');
    if (!slash) return fail(L"Luma CLI: cannot locate Luma.exe\n", 1);
    *slash = 0;
  }
  // Refuse to run outside a Luma session, so it can never address another Orca profile.
  DWORD have = GetEnvironmentVariableW(L"LUMA_ROOT", value, 32700);
  if (!have || have >= 32700) return fail(L"Luma CLI: only available inside Luma\n", 78);
  _snwprintf(expected, 32767, L"%ls\\profile", value);
  have = GetEnvironmentVariableW(L"ORCA_USER_DATA_PATH", value, 32768);
  if (!have || have >= 32768 || _wcsicmp(value, expected) != 0)
    return fail(L"Luma CLI: profile mismatch\n", 78);
  const wchar_t* rest = skip_program(GetCommandLineW());
  int length = _snwprintf(line, 32767, L"\"%ls\\Luma.exe\" \"%ls\\app\\out\\cli\\index.js\"%ls%ls", root,
                          root, *rest ? L" " : L"", rest);
  if (length < 0) return fail(L"Luma CLI: command line too long, use --body-file\n", 1);
  _snwprintf(value, 32767, L"%ls\\Luma.exe", root);
  SetEnvironmentVariableW(L"NODE_OPTIONS", NULL);
  SetEnvironmentVariableW(L"ELECTRON_RUN_AS_NODE", L"1");
  SetEnvironmentVariableW(L"ORCA_CLI_COMMAND", L"orca");
  SetConsoleCtrlHandler(ignore_ctrl, TRUE);
  STARTUPINFOW si = {0};
  PROCESS_INFORMATION pi = {0};
  si.cb = sizeof si;
  si.dwFlags = STARTF_USESTDHANDLES;
  si.hStdInput = GetStdHandle(STD_INPUT_HANDLE);
  si.hStdOutput = GetStdHandle(STD_OUTPUT_HANDLE);
  si.hStdError = GetStdHandle(STD_ERROR_HANDLE);
  if (!CreateProcessW(value, line, NULL, NULL, TRUE, 0, NULL, NULL, &si, &pi))
    return fail(L"Luma CLI: cannot start Luma.exe\n", 1);
  CloseHandle(pi.hThread);
  WaitForSingleObject(pi.hProcess, INFINITE);
  DWORD code = 1;
  GetExitCodeProcess(pi.hProcess, &code);
  return (int)code;
}
