# Share to Taskflow from an iPhone

A Shortcut in the share sheet that sends whatever you shared (text, a link, a
Safari page) to the Taskflow inbox and shows one line saying what happened.

It posts to `POST /api/exec/capture/text` on the public API address
(`docs/public-api-hostname.md`). The first line of the text becomes the task's
title, the whole text its notes, and a link in it the task's source. Everything
lands in the Inbox; nothing is scheduled or filed.

The menu and action names below are from recent iOS versions. Apple renames
them between versions, so yours may read a little differently; search the
action list for the nearest name.

## 1. Make a key for the phone

In Taskflow, on the computer: Settings → API keys.

- App name: `iphone`
- Scope: `propose`
- Create key, then Copy key. It is shown once.

`propose` is the narrowest scope that works: a `read` key is refused (403) by
this route, and `write` is more than the phone needs. Know what `propose`
allows beyond capturing: the key can also read the record and create items;
anything that is yours to decide waits under Proposals. There is no
capture-only scope. Give the phone its own key, not one another app uses, so
you can revoke it alone.

Get the key onto the phone without putting it anywhere that keeps it (AirDrop
or a password manager, not a chat or mail to yourself).

## 2. Build the Shortcut

Shortcuts app → `+` → name it `To Taskflow`.

1. Open the Shortcut's details (the `i` button, or the name at the top) and
   turn on **Show in Share Sheet**. A "Receive … from Share Sheet" block
   appears at the top. Set what it receives to **Text**, **URLs** and
   **Safari web pages**, and switch the other types off. Where it says what to
   do with no input, choose **Ask for Text** (or similar), so the Shortcut
   also works when run by hand.
2. Add the action **Get Contents of URL**, and expand it (Show More):
   - URL: `https://taskflow-api.theclarus.org/api/exec/capture/text`
   - Method: `POST`
   - Headers:
     - `Authorization` = `Bearer tf_…` (the word `Bearer`, a space, then the key)
     - `Content-Type` = `application/json`
   - Request Body: `JSON`, with one field: key `text`, type Text, value the
     **Shortcut Input** variable.
3. Add **Get Dictionary Value**: Get `Value` for the key `message` in
   `Contents of URL`.
4. Add **Show Notification** and put `Dictionary Value` in its text.

Optional fields in the JSON body, both Text: `url` (the page's address, if you
want to send it apart from the text) and `app` (`whatsapp` or `gmail` files the
share under that source kind; anything else is filed as `other`). An empty
value is the same as leaving the field out.

## 3. Test it

1. In Safari, open any page → Share → **To Taskflow**. The first run asks
   whether the Shortcut may connect to `taskflow-api.theclarus.org`: allow it.
2. The notification should read `Captured: …`. The task is in the Inbox with
   the page as its source.
3. Share the same page again. The notification should read
   `Already captured: …` and no second task appears.

To check the key and the address without the phone (`$KEY` holds the key):

```
curl -s -X POST https://taskflow-api.theclarus.org/api/exec/capture/text \
  -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' \
  -d '{"text":"Test from curl"}'
```

The answer is `{ "success": true, "data": { "task": …, "sources": […], "duplicate": false, "message": "Captured: Test from curl" }, "message": "Captured: Test from curl" }`.
Delete the test task from the Inbox afterwards.

If the notification is empty, the call failed and the answer has `error`
instead of `message`. Add a **Quick Look** (or **Show Result**) action on
`Contents of URL` to read it:

| `error` says | Cause |
|---|---|
| `send your API key as …` or `that API key is not valid or has been revoked` (401) | The `Authorization` header is missing, mistyped, or the key was revoked |
| `this key can only read` (403) | The key has the `read` scope; make one with `propose` |
| `text is empty` (400) | Nothing was shared, or the `text` field is not set to Shortcut Input |
| `request body too large` (413) | The share is over 64 KB; share a shorter selection |
| `too many requests` (429) | Over 300 calls a minute on this key |

## What to expect

- Sharing the same link twice, or the same text twice when it has no link, is
  reported as `Already captured` and files nothing, even if the first task is
  now done. If you deleted that task, it is not filed again
  (`Already captured and deleted, so not filed again`). Two different texts
  that carry the same link count as the same share.
- A first line over 200 characters is cut at a word, with `…`. Notes over
  4,000 characters are cut and end with `[cut here: the shared text was longer]`.
- A body of type `text/plain` works too: the body is the text. JSON is easier
  to build in Shortcuts.

## If the phone is lost

On the computer: Settings → API keys → **Revoke** beside `iphone` → confirm.
The key stops working at once (401) and cannot be brought back; nothing else is
affected. What the phone captured stays, marked `app:iphone` in the history.
When you have a phone again, make a new key and paste it into the Shortcut's
`Authorization` header.
