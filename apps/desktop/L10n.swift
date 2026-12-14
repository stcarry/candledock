import Foundation

/// Native UI language, chosen once at startup from the system's preferred language.
/// Korean for "ko*", English for everything else. The web UI keeps its own choice
/// (localStorage) and passes it to the backtest worker separately.
nonisolated let isKorean: Bool = Locale.preferredLanguages.first?.lowercased().hasPrefix("ko") ?? false

/// Picks the Korean or English string. Usage: `tr("파일 열기", "Open File")`.
nonisolated func tr(_ ko: String, _ en: String) -> String { isKorean ? ko : en }
