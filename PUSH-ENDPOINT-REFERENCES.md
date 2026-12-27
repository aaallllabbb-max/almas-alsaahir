# مراجع نطاقات Web Push المسموح بها

يعتمد الخادم allowlist محددة لمضيف endpoint للاشتراكات عبر HTTPS فقط، مع رفض credentials والمنافذ غير الافتراضية والمضيفات غير المعروفة. أُضيفت هذه المراجع لتوثيق سبب قبول مضيفي Apple وMozilla:

- توثيق Apple يطلب السماح بالاتصال إلى `https://*.push.apple.com` عند تقييد الوصول الشبكي؛ يُسمح في التطبيق بمضيف Safari Web Push المعروف `web.push.apple.com` فقط لتقليل سطح SSRF: [Apple — Sending web push notifications in web apps and browsers](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers).
- توثيق Mozilla Autopush يسرد مضيفي الإنتاج `push.services.mozilla.com` و`updates.push.services.mozilla.com`. يستخدم التحقق التطبيق المضيفين هذين فقط، ولا يقبل مضيفي التطوير أو WebSocket: [Mozilla — Autopush Endpoints](https://mozilla-services.github.io/autopush-rs/).

تبقى قائمة FCM الحالية محددةً إلى `fcm.googleapis.com` و`fcmregistrations.googleapis.com`. لا تُستخدم مطابقة جزئية أو wildcard للمضيفات، وتُفحص صيغة URL قبل تخزين الاشتراك أو إرساله.
