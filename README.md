# QR Kit

An extension for SillyTavern that adds a popup context menu, connection switching, and `{{char}}` overrides to Quick Replies. 

1. **Popup Context Menu**: Show the Quick Reply context menu as a popup.
2. **Command Connection**: Use a separate connection for `/gen` and `/genraw`.
3. **Hidden Slash History**: Bring hidden command messages back into context.
4. **Char Placeholder**: Replace or swap `{{char}}`.
5. **Other Settings**: Small fixes and shortcuts.

Open the **QR Kit** drawer in the Extensions panel to configure it.

<br>

## 1. Popup Context Menu

<img width="633" height="1056" alt="image" src="https://github.com/user-attachments/assets/8da9a824-3887-4e49-9f1c-c778b9ed691f" />

<img width="626" height="566" alt="image" src="https://github.com/user-attachments/assets/5aaf3efb-353e-40bc-a4c5-a5ec4ea7d3d9" />


### How to Use
Turn it on in the **CTX Menu** tab, then open a Quick Reply context menu (⋮)

### Features
Opens the context menu as a popup that you can scroll through

<br>

## 2. Command Connection

<img width="634" height="816" alt="image" src="https://github.com/user-attachments/assets/9235f47d-8928-4628-96ab-3e0d66615c53" />


### How to Use
Turn it on in the **Connection** tab, then choose **Connection Profile** or **Preset + Model**.

### Features
* Run the `/gen` and `/genraw` commands with the profile or model that you want
* Optionally limit connection switching to Auto-Execute Quick Replies

<br>

## 3. Hidden Slash History

<img width="631" height="889" alt="image" src="https://github.com/user-attachments/assets/3c542eb3-66fb-45d9-890d-b1653343528f" />


### How to Use
Turn it on in the **History** tab. It applies to Quick Replies that use `name=` with `/sendas`, `/sys`, or `/comment`.

### Features
* When a Quick Reply runs `/gen` or `/genraw`, hidden command messages with the same name as the one it sends can be included in the context. You can set how many to include.
* Choose command message names to keep out of the context, even while this feature is on.

<br>

## 4. Char Placeholder

<img width="233" height="423" alt="image" src="https://github.com/user-attachments/assets/0df5cbcf-4912-48e2-a999-8fd7fb233ef5" />

<img width="643" height="764" alt="image" src="https://github.com/user-attachments/assets/65e66189-0d1b-4905-958b-9ab93a7a9188" />


### How to Use
Open **Char Placeholder** from the wand menu, or from the optional send bar button.


### Features
* **Alter Names**: Save names per character or group chat, and pick one to replace `{{char}}`.
  e.g.) In an "Undertale" bot, an OOC Quick Reply using `/gen` can treat `{{char}}` as "Sans" instead of "Undertale". (still sounds complicated tho..)
* **Swap**: Swap `{{char}}` and `{{user}}`.
* **Scope**: Apply to QR text, the entire prompt, or both.
* **Group Macros**: Optionally replace `{{group}}`, `{{groupNotMuted}}`, and `{{notChar}}` with the chosen name too.

<br>

## 5. Other Settings

<img width="637" height="711" alt="image" src="https://github.com/user-attachments/assets/537f235b-c7fd-4899-a090-bbe6b4d5095d" />


### Features

* **Empty QRs**: Click an empty Quick Reply to open its context menu.

  for Empty QRs, CTX menu changes from this
<img width="117" height="43" alt="image" src="https://github.com/user-attachments/assets/46d42b39-4337-490f-9f9d-eb3dbd0e6836" /> to <img width="65" height="43" alt="image" src="https://github.com/user-attachments/assets/fe99ddd2-4a6c-44df-b0a3-567a1e9bb64a" />

* **Send Bar Button**: Add a Char Placeholder shortcut on the left or right.
* **Mobile Touch Fix**: Drag context menu entries in the QR editor only by the ☰ handle.
   <img width="476" height="133" alt="image" src="https://github.com/user-attachments/assets/44039087-4b4d-48a9-8920-003402d3b61e" />

* **Rename Sync** *(experimental)*: Keep context menu links when renaming a QR set. (But may have an issue)
