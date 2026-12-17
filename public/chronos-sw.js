// Chronos-V service worker: web push rendering + notification actions.
// Done/Snooze land on /notification-action, which performs the action
// server-side through the existing act_on_notification RPC.

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { title: "Chronos-V", body: event.data ? event.data.text() : "" };
  }
  const title = typeof payload.title === "string" ? payload.title : "Chronos-V reminder";
  const actions =
    payload.targetType === "task"
      ? [
          { action: "done", title: "Done" },
          { action: "snooze", title: "Snooze 15m" },
        ]
      : payload.targetType === "appointment"
        ? [
            { action: "open_navigation", title: "Navigate" },
            { action: "snooze", title: "Snooze 15m" },
          ]
        : [{ action: "open", title: "Open" }];
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof payload.body === "string" ? payload.body : "",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag: typeof payload.notificationId === "string" ? payload.notificationId : "chronos-push",
      data: {
        notificationId: payload.notificationId ?? null,
        url: typeof payload.url === "string" ? payload.url : "/today",
      },
      actions,
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const notificationId = event.notification.data?.notificationId;
  const fallbackUrl = event.notification.data?.url;
  if (typeof notificationId !== "string") {
    if (typeof fallbackUrl !== "string" || !fallbackUrl.startsWith("/")) return;
    const target = new URL(fallbackUrl, self.location.origin);
    event.waitUntil(
      clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
        const existing = windows[0];
        if (existing) return existing.navigate(target.href).then(() => existing.focus());
        return clients.openWindow(target.href);
      }),
    );
    return;
  }

  const supported = new Set([
    "done",
    "snooze",
    "reschedule",
    "review_plan",
    "open_navigation",
    "open",
    "dismiss",
  ]);
  const action = supported.has(event.action) ? event.action : "open";
  const url = new URL("/notification-action", self.location.origin);
  url.searchParams.set("notificationId", notificationId);
  url.searchParams.set("action", action);

  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const existing = windows[0];
      if (existing) return existing.navigate(url.href).then(() => existing.focus());
      return clients.openWindow(url.href);
    }),
  );
});
