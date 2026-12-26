/**
 * PURPOSE: Integration test for the register/login flow, hitting the
 * real Express `app` via supertest against a test MongoDB.
 *
 * WHY INTEGRATION TESTS FOR AUTH (over pure unit tests)
 * Auth is a cross-cutting flow through validate -> controller -> service
 * -> repository -> DB -> cookie -- a unit test of any single layer
 * wouldn't catch a wiring bug between them (e.g. wrong cookie name).
 * An integration test exercises the whole path the way a real client
 * would, which is where auth bugs actually hide.
 *
 * NOTE: requires a running MongoDB (set MONGO_URI env var, e.g. to a
 * local/dockerized test instance) to actually execute.
 */
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { buildApp } from '../src/app';
import { closeQueue } from '../src/queues/queue';

const app = buildApp();

describe('Auth flow', () => {
  const email = `test_${Date.now()}@example.com`;
  let mongoServer: MongoMemoryServer | undefined;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create({ instance: { launchTimeout: 30_000 } });
    await mongoose.connect(mongoServer.getUri());
  }, 120_000);

  afterAll(async () => {
    await closeQueue();
    await mongoose.connection.close();
    if (mongoServer) await mongoServer.stop();
  });

  it('registers a new user and returns an access token', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Test User', email, password: 'password123' });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.accessToken).toBeDefined();
    expect(res.headers['set-cookie']).toBeDefined();
  });

  it('rejects duplicate email registration', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Test User', email, password: 'password123' });

    expect(res.status).toBe(409);
    expect(res.body.success).toBe(false);
  });

  it('rejects login with wrong password', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email, password: 'wrongpassword' });

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });

  it('logs in with correct credentials even within the same second as registration', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email, password: 'password123' });

    expect(res.status).toBe(200);
    expect(res.body.data.user.email).toBe(email);
    expect(res.body.data.accessToken).toBeDefined();
  });

  it('returns current user on /api/auth/me and rotates refresh token cleanly', async () => {
    const agent = request.agent(app);
    const loginRes = await agent
      .post('/api/auth/login')
      .send({ email, password: 'password123' });
    expect(loginRes.status).toBe(200);

    const meRes = await agent.get('/api/auth/me');
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.role).toBe('user');

    const oldCookies = loginRes.headers['set-cookie'];
    const refreshRes = await agent.post('/api/auth/refresh');
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.data.accessToken).toBeDefined();

    // Old refresh token was rotated (revoked) and cannot be reused
    const reuseRes = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', oldCookies);
    expect(reuseRes.status).toBe(401);

    const logoutRes = await agent.post('/api/auth/logout');
    expect(logoutRes.status).toBe(200);

    const postLogoutRefresh = await agent.post('/api/auth/refresh');
    expect(postLogoutRefresh.status).toBe(401);
  });
});
