// Ledi iOS Homescreen Widget (Scriptable)
const WIDGET_URL = "PASTE_HER_TRACKER_WIDGET_URL_HERE";

const req = new Request(WIDGET_URL);
const data = await req.loadJSON();

const w = new ListWidget();
w.backgroundColor = new Color(data.bg || "#FAF8F5");
w.setPadding(16, 16, 16, 16);

const title = w.addText("LEDI");
title.font = Font.semiboldSystemFont(11);
title.textColor = new Color(data.accent || "#8E84A8");

w.addSpacer(8);

const phase = w.addText(data.phase || "Calm");
phase.font = Font.boldSystemFont(20);
phase.textColor = new Color("#2F2A28");

if (data.cycle_day) {
  const day = w.addText(`Day ${data.cycle_day}`);
  day.font = Font.systemFont(13);
  day.textColor = new Color("#766E6B");
}

if (data.unread_notes > 0) {
  w.addSpacer(6);
  const note = w.addText(`${data.unread_notes} new note${data.unread_notes > 1 ? "s" : ""}`);
  note.font = Font.mediumSystemFont(12);
  note.textColor = new Color(data.accent || "#8E84A8");
}

Script.setWidget(w);
Script.complete();
