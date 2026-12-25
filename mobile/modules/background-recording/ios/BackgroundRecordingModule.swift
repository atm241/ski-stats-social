import CoreLocation
import ExpoModulesCore

/// Holds Apple's background activity session while a ski day is being recorded. expo-location's
/// background task doesn't make one, and without it iOS can stop delivering GPS to a locked phone.
public class BackgroundRecordingModule: Module {
  /// A CLBackgroundActivitySession; stored untyped because the app also runs on iOS 16.
  private var session: Any?

  public func definition() -> ModuleDefinition {
    Name("BackgroundRecording")

    AsyncFunction("start") {
      guard #available(iOS 17.0, *), self.session == nil else { return }
      self.session = CLBackgroundActivitySession()
    }
    .runOnQueue(.main)

    AsyncFunction("stop") {
      if #available(iOS 17.0, *) {
        (self.session as? CLBackgroundActivitySession)?.invalidate()
      }
      self.session = nil
    }
    .runOnQueue(.main)
  }
}
