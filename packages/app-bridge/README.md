# @meadowboard/app-bridge

The framework-free `postMessage` bridge between Meadowboard and the sandboxed iframes of installed apps. It checks message origins and the app's granted scopes, and passes theme tokens and the user's locale to the app.

It must not depend on Vue or any other UI framework, so apps can use any framework.
