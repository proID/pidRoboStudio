#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <string>
#include <vector>

namespace {
int showError(const std::wstring& message, DWORD code = 0) {
    std::wstring detail = message;
    if (code) {
        wchar_t* systemMessage = nullptr;
        FormatMessageW(FORMAT_MESSAGE_ALLOCATE_BUFFER | FORMAT_MESSAGE_FROM_SYSTEM |
            FORMAT_MESSAGE_IGNORE_INSERTS, nullptr, code, 0,
            reinterpret_cast<wchar_t*>(&systemMessage), 0, nullptr);
        detail += L"\n\nWindows-Fehler " + std::to_wstring(code);
        if (systemMessage) {
            detail += L": ";
            detail += systemMessage;
            LocalFree(systemMessage);
        }
    }
    MessageBoxW(nullptr, detail.c_str(), L"pidRoboStudio", MB_OK | MB_ICONERROR);
    return 1;
}
}

int WINAPI wWinMain(HINSTANCE, HINSTANCE, PWSTR arguments, int) {
    std::vector<wchar_t> modulePath(32768);
    const DWORD length = GetModuleFileNameW(nullptr, modulePath.data(), static_cast<DWORD>(modulePath.size()));
    if (!length || length >= modulePath.size()) {
        return showError(L"Der Programmordner konnte nicht ermittelt werden.", GetLastError());
    }
    const std::wstring location(modulePath.data(), length);
    const std::wstring executable = location.substr(0, location.find_last_of(L"\\/")) + L"\\VSCodium.exe";
    const DWORD attributes = GetFileAttributesW(executable.c_str());
    if (attributes == INVALID_FILE_ATTRIBUTES || (attributes & FILE_ATTRIBUTE_DIRECTORY)) {
        return showError(L"Die Anwendungsdatei VSCodium.exe fehlt. Bitte das gesamte pidRoboStudio-Paket "
            L"entpacken und pidRoboStudio.exe im Programmordner belassen.\n\nErwartete Datei:\n" + executable);
    }
    // Only this process and its child are affected, never the user's environment.
    if (!SetEnvironmentVariableW(L"ELECTRON_RUN_AS_NODE", nullptr) && GetLastError() != ERROR_ENVVAR_NOT_FOUND) {
        return showError(L"Die Startumgebung konnte nicht vorbereitet werden.", GetLastError());
    }
    // Preserve the raw arguments, including quotes and Unicode, without using a shell.
    // Retain the caller's working directory so relative project paths still resolve.
    std::wstring commandLine = L"\"" + executable + L"\"";
    if (arguments && *arguments) commandLine += L" " + std::wstring(arguments);
    STARTUPINFOW startup = {};
    startup.cb = sizeof(startup);
    PROCESS_INFORMATION process = {};
    if (!CreateProcessW(executable.c_str(), commandLine.data(), nullptr, nullptr, FALSE,
            CREATE_NO_WINDOW, nullptr, nullptr, &startup, &process)) {
        return showError(L"pidRoboStudio konnte nicht gestartet werden.\n\n" + executable, GetLastError());
    }
    CloseHandle(process.hThread);
    CloseHandle(process.hProcess);
    return 0;
}
