import { acceptsOrigin } from "./config.ts"
import { it, beforeAll, afterAll, expect } from "vitest"
import request from "supertest"
import mongoose from "mongoose"
import { randomUUID } from "node:crypto"
import { app } from "./app.ts"
import { connect } from "./store.ts"
import { runJob } from "./jobs.ts"
import { demo } from "../../../fixtures/demo/index.ts"
const uri = "mongodb://127.0.0.1:27017/ds_test_" + randomUUID()
const client = request.agent(app),
  other = request.agent(app),
  root = "/api/v1",
  origin = "http://localhost:5173"
const post = (url: string, data: object) =>
  client
    .post(root + url)
    .set("Origin", origin)
    .send(data)
beforeAll(() => connect(uri))
afterAll(async () => {
  await mongoose.connection.dropDatabase()
  await mongoose.disconnect()
})
it("keeps hosted writes same-origin and probes free of workspace cookies", async () => {
  const host = "https://demo.onrender.com"
  expect(acceptsOrigin(host, host)).toBe(true)
  for (const value of [undefined, origin, host + ".example.org", "null"])
    expect(acceptsOrigin(value, host)).toBe(false)
  const probe = await request(app)
    .get(root + "/health")
    .expect(200)
  expect(probe.headers["set-cookie"]).toBeUndefined()
  expect(probe.headers["ratelimit-limit"]).toBeUndefined()
})
it("isolates workspaces and cascades snapshots", async () => {
  const p = (await post("/projects", { name: " Foo " }).expect(201)).body.data
  const path = root + "/projects/" + p._id
  await post("/projects", { name: "fOO" }).expect(409)
  await other.get(path).expect(404)
  await other
    .post(root + "/projects")
    .set("Origin", origin)
    .send({ name: "foo" })
    .expect(201)
  const payload = { ...demo, projectId: p._id, name: "release" }
  await post("/analyses", { ...payload, existingSchemaSql: "drop table t" }).expect(422)
  const id = (await post("/analyses", payload).expect(201)).body.data._id
  const url = root + "/analyses/" + id
  await client.patch(path).set("Origin", origin).send({ name: "Renamed" }).expect(200)
  await mongoose.disconnect()
  await client.get(path).expect(503)
  await connect(uri)
  expect((await client.get(url)).body.data.projectName).toBe("Foo")
  expect((await client.get(root + "/analyses")).body.data).toHaveLength(1)
  await other.get(url).expect(404)
  await other.get(url + "/export?format=json").expect(404)
  await other.delete(url).set("Origin", origin).expect(404)
  const exported = (await client.get(url + "/export?format=json")).body
  expect(exported.inputs).toEqual(demo)
  expect(exported.workspaceId).toBeUndefined()
  await client.delete(path).set("Origin", origin).expect(204)
  await client.get(url).expect(404)
}, 15000)
it("reports locations and limits", async () => {
  const path = "/schemas/validate"
  expect(
    (await post(path, { sql: "create table t(\na int" }).expect(422)).body.error.details[0].line,
  ).toBe(2)
  expect((await post(path, { sql: demo.existingSchemaSql })).body.data.tableCount).toBe(10)
  await post(path, { sql: "x".repeat(1048577) }).expect(413)
  await client.get(root + "/projects/no").expect(400)
  await client
    .post(root + path)
    .send({})
    .expect(403)
  await client
    .post(root + path)
    .set("Origin", origin)
    .send("x")
    .expect(415)
  await expect(runJob(demo, 1)).rejects.toMatchObject({ status: 504 })
})
it("reuses demonstration project", async () => {
  const a = await post("/demo", {}).expect(201),
    b = await post("/demo", {}).expect(201)
  expect(a.body.data._id).not.toEqual(b.body.data._id)
  expect((await client.get(root + "/projects")).body.data).toHaveLength(1)
  await client
    .delete(root + "/analyses/" + a.body.data._id)
    .set("Origin", origin)
    .expect(204)
})
const sendRun = (token: string, data: object) =>
  request(app)
    .post(root + "/events")
    .set("Authorization", "Bearer " + token)
    .send(data)
const setup = async (name: string) => {
  const projectId = (await post("/projects", { name })).body.data._id
  const body = { projectId, name: "Daily load", intervalMinutes: 1440, timeoutMinutes: 60 }
  const { _id, token } = (await post("/pipelines", body).expect(201)).body.data
  return { body, token, path: root + "/pipelines/" + _id }
}
const start = { runId: "load-1", status: "running", startedAt: "2026-01-01T01:00:00Z" }
const finish = {
  ...start,
  status: "failed",
  finishedAt: "2026-01-01T01:02:00Z",
  error: "Column missing",
}
it("isolates keys, revokes old credentials and cascades on project deletion", async () => {
  const { token, body, path } = await setup("Reports")
  await post("/pipelines", { ...body, name: "daily LOAD" }).expect(409)
  await other
    .post(root + "/pipelines")
    .set("Origin", origin)
    .send(body)
    .expect(404)
  await other
    .post(path + "/key")
    .set("Origin", origin)
    .send({})
    .expect(404)
  await other.delete(path).set("Origin", origin).expect(404)
  await request(app)
    .post(root + "/events")
    .send(start)
    .expect(401)
  await sendRun(token, { ...start, rows: 2 }).expect(400)
  const key = (
    await client
      .post(path + "/key")
      .set("Origin", origin)
      .send({})
      .expect(200)
  ).body.data.token
  await sendRun(token, start).expect(404)
  await sendRun(key, start).expect(204)
  expect((await other.get(root + "/pipelines")).body.data).toEqual([])
  const view = (await client.get(root + "/pipelines")).body.data[0]
  expect(Object.keys(view).sort()).toEqual([
    "_id",
    "createdAt",
    "intervalMinutes",
    "name",
    "projectId",
    "runs",
    "timeoutMinutes",
  ])
  await client
    .delete(root + "/projects/" + body.projectId)
    .set("Origin", origin)
    .expect(204)
  await sendRun(key, finish).expect(404)
})
it("accepts exact replays and prevents competing outcomes or changed start times", async () => {
  const { token, path } = await setup("Events")
  await sendRun(token, start).expect(204)
  await sendRun(token, start).expect(204)
  await sendRun(token, { ...start, startedAt: "2026-01-01T00:00:00Z" }).expect(409)
  const responses = await Promise.all([
    sendRun(token, finish),
    sendRun(token, { ...finish, error: "Different outcome" }),
  ])
  expect(responses.map((r) => r.status).sort()).toEqual([204, 409])
  const stored = (await client.get(root + "/pipelines")).body.data[0].runs
  expect(stored).toHaveLength(1)
  await sendRun(token, stored[0]).expect(204)
  await sendRun(token, start).expect(409)
  await client.delete(path).set("Origin", origin).expect(204)
  await sendRun(token, finish).expect(404)
})
it("only links reports from the same project and retains links on completion", async () => {
  const { token, body, path } = await setup("Matching")
  const report = (await post("/analyses", { ...demo, name: "Review", projectId: body.projectId }))
    .body.data._id
  const different = (await post("/demo", {})).body.data._id
  const link = (analysisId: string | null) =>
    client
      .patch(path + "/report")
      .set("Origin", origin)
      .send({ runId: start.runId, analysisId })
  await sendRun(token, { ...start, analysisId: report }).expect(400)
  await sendRun(token, start).expect(204)
  await link(different).expect(404)
  await link(report).expect(204)
  await sendRun(token, finish).expect(204)
  expect((await client.get(root + "/pipelines")).body.data[0].runs[0].analysisId).toBe(report)
  await link(null).expect(204)
  expect((await client.get(root + "/pipelines")).body.data[0].runs[0].analysisId).toBeUndefined()
})
it("keeps late completions after 50 newer starts without trapping an overdue run", async () => {
  const { token } = await setup("Long history")
  await sendRun(token, start).expect(204)
  for (let i = 1; i <= 50; i++) {
    const time = new Date(Date.parse(start.startedAt) + i * 1000).toISOString()
    await sendRun(token, {
      runId: "batch-" + i,
      status: "succeeded",
      startedAt: time,
      finishedAt: time,
    }).expect(204)
  }
  await sendRun(token, finish).expect(204)
  const runs = (await client.get(root + "/pipelines")).body.data[0].runs
  expect(runs).toHaveLength(50)
  expect(runs[49]).toMatchObject({ runId: start.runId, status: "failed" })
}, 15000)
it("rejects cycles, stale updates and foreign resources and preserves a plan snapshot", async () => {
  const { token, path, body } = await setup("Recovery")
  const source = path.split("/").at(-1)
  const target = (await post("/pipelines", { ...body, name: "Dashboard" })).body.data._id
  const project = "/projects/" + body.projectId
  const graph = root + project + "/dependencies"
  const edges = [{ source, target }]
  const updateGraph = (links: object[]) =>
    client.patch(graph).set("Origin", origin).send({ revision: 0, edges: links })
  await updateGraph([...edges, { source: target, target: source }]).expect(422)
  await updateGraph([{ source, target: body.projectId }]).expect(422)
  await updateGraph(edges).expect(204)
  await updateGraph([]).expect(409)
  await other.get(root + project + "/recovery").expect(404)
  await sendRun(token, finish).expect(204)
  const data = { projectId: body.projectId, pipelineId: source, runId: start.runId, revision: 1 }
  await post("/plans", { ...data, runId: "absent" }).expect(422)
  await post("/plans", { ...data, revision: 0 }).expect(409)
  const url = root + "/plans/" + (await post("/plans", data).expect(201)).body.data._id
  await other.get(url).expect(404)
  await other.delete(url).set("Origin", origin).expect(404)
  const read = async () => (await client.get(url).expect(200)).body.data
  const snapshot = await read()
  expect(snapshot.workspaceId).toBeUndefined()
  expect(snapshot.impact.map((i: { name: string }) => i.name)).toEqual(["Daily load", "Dashboard"])
  const step = (direction: string, version: number) =>
    client.patch(url).set("Origin", origin).send({ direction, version })
  await step("undo", 0).expect(409)
  await step("complete", 0).expect(204)
  await step("complete", 0).expect(409)
  expect((await read()).progress).toBe(1)
  await step("undo", 1).expect(204)
  await client.delete(path).set("Origin", origin).expect(204)
  expect((await client.get(root + project + "/recovery")).body.data.edges).toEqual([])
  expect((await read()).impact).toEqual(snapshot.impact)
  await client
    .delete(root + project)
    .set("Origin", origin)
    .expect(204)
  await client.get(url).expect(404)
})
it("profiles privately and scopes quality reports, links and deletion", async () => {
  const { body, path, token } = await setup("Quality")
  const { projectId } = body
  const data = {
    projectId,
    name: "Customers",
    csv: "id,email\n1,private@example.org\n1,",
    rules: [{ kind: "unique", column: "id" }],
    link: { pipelineId: path.split("/").at(-1), runId: start.runId },
  }
  const profile = await post("/quality/profile", { csv: data.csv }).expect(200)
  expect(profile.text).not.toContain("private@example.org")
  await post("/quality/profile", { csv: 'id\n"secret' }).expect(422)
  await post("/quality/profile", { csv: "x".repeat(1048577) }).expect(413)
  await sendRun(token, start).expect(204)
  await post("/quality", data).expect(404)
  await sendRun(token, finish).expect(204)
  await post("/quality", { ...data, rules: [{ kind: "date", column: "absent" }] }).expect(422)
  const save = async () =>
    root + "/quality/" + (await post("/quality", data).expect(201)).body.data._id
  const url = await save()
  const report = await client.get(url).expect(200)
  expect(report.body.data).toMatchObject({
    status: "Fail",
    affected: 2,
    rows: 2,
    pipelineName: "Daily load",
  })
  expect(report.text).not.toContain("private@example.org")
  expect(report.body.data.workspaceId).toBeUndefined()
  const stored = await mongoose.connection.collection("qualityreports").findOne({ projectId })
  expect(stored).toBeTruthy()
  expect(JSON.stringify(stored)).not.toContain("private@example.org")
  await other.get(url).expect(404)
  await other.delete(url).set("Origin", origin).expect(404)
  await other
    .post(root + "/quality")
    .set("Origin", origin)
    .send(data)
    .expect(404)
  const project = root + "/projects/" + projectId
  expect((await client.get(project + "/quality")).body.data).toHaveLength(1)
  await client.delete(url).set("Origin", origin).expect(204)
  await client.get(url).expect(404)
  const second = await save()
  await client.delete(project).set("Origin", origin).expect(204)
  await client.get(second).expect(404)
})

it("plans from verified failed quality checks even after a successful run", async () => {
  const {
    body: { projectId },
    path,
    token,
  } = await setup("Output")
  await sendRun(token, {
    ...start,
    status: "succeeded",
    finishedAt: finish.finishedAt,
    rows: 2,
  }).expect(204)
  const link = { pipelineId: path.split("/").at(-1), runId: start.runId }
  const save = async (csv: string) =>
    (
      await post("/quality", {
        projectId,
        name: "Orders",
        link,
        csv,
        rules: [{ column: "id", kind: "unique" }],
      }).expect(201)
    ).body.data._id
  const request = { projectId, ...link, revision: 0, qualityId: await save("id\n1\n1") }
  await post("/plans", { ...request, runId: "other" }).expect(404)
  await post("/plans", { ...request, qualityId: await save("id\n1\n2") }).expect(404)
  const plan = await post("/plans", request).expect(201)
  expect(
    (await client.get(root + "/plans/" + plan.body.data._id)).body.data.incident,
  ).toMatchObject({ kind: "Quality failure", qualityId: request.qualityId })
})
