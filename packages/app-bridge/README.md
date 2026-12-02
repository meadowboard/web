# @meadowboard/app-bridge

The framework-free `postMessage` bridge between Meadowboard and the sandboxed iframes of installed apps. It checks message origins and the app's granted scopes, and passes theme tokens and the user's locale to the app.

It must not depend on Vue or any other UI framework, so apps can use any framework.

The protocol is specified in `specs/app-bridge.md` in `meadowboard/server`, with the `AppBridge*` schemas in `specs/openapi/v1.yaml`.

## Host side

`BridgeHost` runs in the Meadowboard client, one instance per app iframe:

- Accepts the app's `hello` only from the iframe's own `contentWindow` (and, with `allow-same-origin`, only from the slot's origin), once per page load. It answers with `connect` and a transferred `MessagePort`, then talks only over that port.
- Validates every message, drops oversized and unrelated ones, and closes the port after 10 malformed messages.
- Checks each request against the app's granted scopes and allows at most 20 pending requests.
- Reads go through a `read` callback that uses the public API with the user's session. Confidential items are reported as `item.not_found` (and left out of lists) unless the app has `confidential:read`, independently of the server's own check.
- `mutation.submit` checks the mutation's policy (apps only, the mutation's scopes, a user confirmation for high-risk ones) and is never queued offline.
- Clamps `resize` for inline slots, throttles `notify` to one message every 2 seconds, and validates attachment picks before `dialog.close`.
- Never passes internal error text to the app.

`sandboxFor()` and `frameUrl()` build the iframe's `sandbox` attribute and URL.

## App side

Inside the app's iframe:

```ts
import { connect } from '@meadowboard/app-bridge';

const bridge = await connect({ allowedOrigins: ['https://acme.meadowboard.com'] });
bridge.applyTheme(document.documentElement);
document.documentElement.lang = bridge.locale;
bridge.forwardEscape(document); // dialogs: unhandled Escape closes the dialog
bridge.on('context.changed', render);
bridge.ready();

const { item } = await bridge.request('item.get');
```

`connect()` posts `hello` to the parent and accepts `connect` only from the parent window and one of `allowedOrigins`. `request()` rejects with a `BridgeRequestError` carrying the host's `reason_key` (and `scope` for missing scopes). Locally, `connect()` and `request()` can also reject with `bridge.timeout`, `bridge.version_unsupported` or `bridge.closed`; these never travel over the bridge.
