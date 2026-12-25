Pod::Spec.new do |s|
  s.name           = 'BackgroundRecording'
  s.version        = '1.0.0'
  s.summary        = 'Keeps GPS recording going while the phone is locked'
  s.author         = 'Gapr'
  s.homepage       = 'https://github.com/atm241/ski-stats-social'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  s.source_files = '**/*.swift'
end
