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
