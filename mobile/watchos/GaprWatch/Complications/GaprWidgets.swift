import WidgetKit
import SwiftUI
import AppIntents

/// Watch-face complications for Gapr:
///   - `accessoryCircular`: one-tap quick-launch into recording (Action Button alternative for
///     non-Ultra watches), showing the ski glyph.
///   - `accessoryRectangular`: season vertical at a glance, read from the shared App Group so the
///     number survives without the app running.
///
/// Season vert is written by the iPhone Gapr app into the shared App Group defaults; the watch app
/// also updates it on sync. If nothing's been written yet we show a friendly zero.

// MARK: - Shared season store (App Group)

enum SeasonStore {
    /// Must match the App Group added to BOTH the watch app and its widget extension entitlements.
    static let appGroup = "group.com.gapr.shared"
    private static let seasonVertKey = "season.verticalFt"

    static var seasonVerticalFt: Int {
        UserDefaults(suiteName: appGroup)?.integer(forKey: seasonVertKey) ?? 0
    }

    static func setSeasonVerticalFt(_ value: Int) {
        UserDefaults(suiteName: appGroup)?.set(value, forKey: seasonVertKey)
        WidgetCenter.shared.reloadAllTimelines()
    }
}

// MARK: - Timeline

struct GaprEntry: TimelineEntry {
    let date: Date
    let seasonVerticalFt: Int
}

struct GaprProvider: TimelineProvider {
    func placeholder(in context: Context) -> GaprEntry {
        GaprEntry(date: Date(), seasonVerticalFt: 128_400)
    }

    func getSnapshot(in context: Context, completion: @escaping (GaprEntry) -> Void) {
        completion(GaprEntry(date: Date(), seasonVerticalFt: SeasonStore.seasonVerticalFt))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<GaprEntry>) -> Void) {
        let entry = GaprEntry(date: Date(), seasonVerticalFt: SeasonStore.seasonVerticalFt)
        // Season vert changes only after a synced day; a daily refresh is plenty.
        let next = Calendar.current.date(byAdding: .hour, value: 6, to: Date()) ?? Date().addingTimeInterval(21_600)
        completion(Timeline(entries: [entry], policy: .after(next)))
    }
}

// MARK: - Views

struct GaprComplicationView: View {
    @Environment(\.widgetFamily) private var family
    let entry: GaprEntry

    var body: some View {
        switch family {
        case .accessoryCircular:
            circular
        case .accessoryRectangular:
            rectangular
        default:
            circular
        }
    }

    /// Quick-launch: tapping runs the start intent (which opens the app into the HUD).
    private var circular: some View {
        ZStack {
            AccessoryWidgetBackground()
            Image(systemName: "figure.skiing.downhill")
                .font(.system(size: 20, weight: .bold))
        }
        .widgetLabel("Gapr")
    }

    private var rectangular: some View {
        VStack(alignment: .leading, spacing: 1) {
            Label("GAPR SEASON", systemImage: "mountain.2.fill")
                .font(.system(size: 11, weight: .heavy))
                .widgetAccentable()
            Text("\(entry.seasonVerticalFt.formatted(.number.grouping(.automatic))) ft")
                .font(.system(size: 22, weight: .black, design: .rounded))
                .minimumScaleFactor(0.6)
            Text("vertical")
                .font(.system(size: 11))
                .foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

// MARK: - Widget definitions

struct GaprQuickLaunchComplication: Widget {
    let kind = "GaprQuickLaunch"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: GaprProvider()) { entry in
            GaprComplicationView(entry: entry)
                // Deep-links into the start intent so a tap begins a workout.
                .widgetURL(URL(string: "gapr://start"))
        }
        .configurationDisplayName("Start Skiing")
        .description("Tap to start recording a ski day with Gapr.")
        .supportedFamilies([.accessoryCircular])
    }
}

struct GaprSeasonVertComplication: Widget {
    let kind = "GaprSeasonVert"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: GaprProvider()) { entry in
            GaprComplicationView(entry: entry)
                .widgetURL(URL(string: "gapr://season"))
        }
        .configurationDisplayName("Season Vert")
        .description("Your total vertical this season.")
        .supportedFamilies([.accessoryRectangular])
    }
}

// MARK: - Bundle

@main
struct GaprWidgetBundle: WidgetBundle {
    var body: some Widget {
        GaprQuickLaunchComplication()
        GaprSeasonVertComplication()
    }
}
