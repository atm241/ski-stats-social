import ExpoModulesCore
import UIKit

public class AppIconModule: Module {
  public func definition() -> ModuleDefinition {
    Name("AppIcon")

    // nil is the main icon. iOS tells the person every time the icon changes, so an icon that's
    // already showing is left alone.
    AsyncFunction("setIcon") { (name: String?, promise: Promise) in
      let app = UIApplication.shared
      guard app.alternateIconName != name else {
        promise.resolve()
        return
      }
      app.setAlternateIconName(name) { error in
        if let error {
          promise.reject("ERR_APP_ICON", error.localizedDescription)
        } else {
          promise.resolve()
        }
      }
    }
    .runOnQueue(.main)
  }
}
