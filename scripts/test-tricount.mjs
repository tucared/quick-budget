// A throwaway Tricount with fake data, to test the sync without anyone's real one.
//
//   node scripts/test-tricount.mjs create   prints the link to connect in Settings → Tricount
//   node scripts/test-tricount.mjs change   edits, adds and deletes entries: sync again
//   node scripts/test-tricount.mjs delete   when done
//
// In Settings → Tricount, map "tricount participant" (Ana here: Tricount doesn't let the
// creator be renamed) to User One, Ben to User Two, and exclude Friend.
// Tricount has no official API: https://github.com/elrandar/tricount-api/blob/main/API.md
import { generateKeyPairSync, randomUUID } from "node:crypto"
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { URL } from "node:url"
import { EnvHttpProxyAgent, fetch } from "undici"

const STATE = join(tmpdir(), "test-tricount.json")
const dispatcher = new EnvHttpProxyAgent()
// The same app version as the sync, so an outdated one fails here too.
const client = readFileSync(new URL("../src/lib/tricount/client.ts", import.meta.url), "utf8")
const userAgent = client.match(/USER_AGENT = "([^"]+)"/)[1]

let session = {}
async function call(method, path, body) {
  const response = await fetch(`https://api.tricount.bunq.com/v1/${path}`, {
    method,
    dispatcher,
    headers: {
      "User-Agent": userAgent,
      "app-id": session.appId,
      "X-Bunq-Client-Request-Id": randomUUID(),
      "Content-Type": "application/json",
      ...(session.token && { "X-Bunq-Client-Authentication": session.token }),
    },
    body: body && JSON.stringify(body),
  })
  const text = await response.text()
  if (!response.ok) throw new Error(`${method} ${path}: HTTP ${response.status} ${text}`)
  return JSON.parse(text).Response
}

const registry = () => `user/${session.userId}/registry/${session.registryId}`
const money = (value, currency = "EUR") => ({ value: value.toFixed(2), currency })

// Expenses are negative in Tricount, income positive.
function entry(description, type, payer, total, shares, extra = {}) {
  const sign = type === "INCOME" ? 1 : -1
  return {
    uuid: randomUUID(),
    description,
    type_transaction: type,
    status: "ACTIVE",
    amount: money(sign * total),
    membership_uuid_owner: session.members[payer],
    allocations: Object.entries(shares).map(([name, share]) => ({
      membership_uuid: session.members[name],
      amount: money(sign * share),
      type: "AMOUNT",
    })),
    date: `${new Date().toISOString().slice(0, 8)}02 12:00:00.000000`,
    ...extra,
  }
}
const add = async (e) => {
  const [{ Id }] = await call("POST", `${registry()}/registry-entry`, e)
  session.entries[e.description] = Id.id
}

async function create() {
  if (existsSync(STATE)) throw new Error("There is one already: delete it first")
  session = { appId: randomUUID(), entries: {} }
  const key = generateKeyPairSync("rsa", { modulusLength: 2048 }).publicKey
  const signIn = await call("POST", "session-registry-installation", {
    app_installation_uuid: session.appId,
    client_public_key: key.export({ type: "spki", format: "pem" }).toString(),
    device_description: "Android",
  })
  session.token = signIn.find((r) => r.Token).Token.token
  session.userId = signIn.find((r) => r.UserPerson).UserPerson.id

  const [{ Id }] = await call("POST", `user/${session.userId}/registry`, {
    currency: "EUR",
    title: "Quick Budget test",
    description: "Fake data",
  })
  session.registryId = Id.id
  writeFileSync(STATE, JSON.stringify(session))
  const read = async () => (await call("GET", `user/${session.userId}/registry?registry_id=${Id.id}`))[0].Registry
  // A new Tricount has one member, its creator.
  const creator = (await read()).memberships[0].RegistryMembershipNonUser
  session.members = { Ana: creator.uuid, Ben: randomUUID(), Friend: randomUUID() }
  await call("PUT", registry(), {
    memberships: Object.entries(session.members).map(([name, uuid]) => ({
      uuid,
      status: "ACTIVE",
      auto_add_card_transaction: "",
      setting: null,
      alias: { type: "UUID", value: uuid, name },
    })),
  })
  await add(entry("We pay, all share", "NORMAL", "Ana", 90, { Ana: 30, Ben: 30, Friend: 30 }))
  await add(entry("We pay for Friend only", "NORMAL", "Ben", 25, { Friend: 25 }))
  await add(entry("Friend pays, all share", "NORMAL", "Friend", 60, { Ana: 20, Ben: 20, Friend: 20 }))
  await add(entry("Friend pays, not for us", "NORMAL", "Friend", 11, { Friend: 11 }))
  await add(entry("We receive income", "INCOME", "Ana", 45, { Ana: 15, Ben: 15, Friend: 15 }))
  await add(entry("Friend pays us back", "BALANCE", "Friend", 40, { Ana: 40, Friend: 0 }))
  await add(entry("We pay Friend back", "BALANCE", "Ben", 17, { Friend: 17, Ben: 0 }))
  await add(entry("Between us", "BALANCE", "Ana", 5, { Ben: 5, Ana: 0 }))
  await add(
    entry("Paid in reais", "NORMAL", "Ana", 10, { Ana: 5, Friend: 5 }, {
      amount_local: money(-60, "BRL"),
      exchange_rate: "0.1666666667",
    })
  )
  writeFileSync(STATE, JSON.stringify(session))
  console.log(`https://tricount.com/${(await read()).public_identifier_token}`)
}

async function change() {
  const edit = (description, body) =>
    call("PUT", `${registry()}/registry-entry/${session.entries[description]}`, body)
  await edit("We pay, all share", entry("We pay, all share", "NORMAL", "Ana", 120, { Ana: 40, Ben: 40, Friend: 40 }, { uuid: undefined }))
  await edit("Friend pays, all share", { membership_uuid_owner: session.members.Ben })
  await edit("Paid in reais", { membership_uuid_owner: session.members.Friend })
  await call("DELETE", `${registry()}/registry-entry/${session.entries["We pay for Friend only"]}`)
  await add(entry("Added later", "NORMAL", "Ben", 8, { Ben: 4, Friend: 4 }))
  console.log("Changed: 90 to 120, two payers swapped, one entry deleted, one added.")
}

const command = process.argv[2]
if (command !== "create") session = JSON.parse(readFileSync(STATE, "utf8"))
if (command === "create") await create()
else if (command === "change") await change()
else if (command === "delete") {
  await call("DELETE", registry())
  rmSync(STATE)
  console.log("Deleted.")
} else throw new Error("Use create, change or delete")
