// Objective-C interface that exposes GaprWatchBridge (Swift) to the React Native bridge.
//
// This file makes the Swift class discoverable by React Native and declares the methods/events JS
// can call. The Swift implementation lives in GaprWatchBridge.swift. Both belong to the Expo iOS
// app target; make sure the target has an Objective-C bridging header (Expo generates one) so the
// `#import <React/...>` headers and the Swift class resolve.

#import <React/RCTBridgeModule.h>
#import <React/RCTEventEmitter.h>

@interface RCT_EXTERN_MODULE(GaprWatchBridge, RCTEventEmitter)

// Returns [{ path, name }] for every GPX received while JS wasn't listening.
RCT_EXTERN_METHOD(drainPending:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

// Delete a GPX from the inbox once JS has uploaded it.
RCT_EXTERN_METHOD(markConsumed:(NSString *)path)

@end
