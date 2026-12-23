# Ledi Android Widget Setup (KWGT)

1. Copy your **Partner Widget URL** from **Ledi -> Settings**.
2. In **KWGT**, add a new widget -> create a **Text** item with formula:
   `$wg("YOUR_PARTNER_WIDGET_URL", json, .phase)$ • $wg("YOUR_PARTNER_WIDGET_URL", json, .mood_tags[0])$`
3. Set the widget's **Touch Action** to open your deployed Ledi web app URL.
