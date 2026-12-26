jest.mock('dotenv', () => ({ config: jest.fn() }));

describe('getRedisOptions', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.resetModules();
    process.env = { ...originalEnv };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('parses rediss:// REDIS_URL with username, password, db, and TLS', async () => {
    process.env.REDIS_URL = 'rediss://default:secret%40pass@example.upstash.io:6380/2';
    const { getRedisOptions } = await import('../src/config/redis');
    const opts = getRedisOptions();

    expect(opts.host).toBe('example.upstash.io');
    expect(opts.port).toBe(6380);
    expect(opts.username).toBe('default');
    expect(opts.password).toBe('secret@pass');
    expect(opts.db).toBe(2);
    expect(opts.tls).toEqual({});
    expect(opts.maxRetriesPerRequest).toBeNull();
  });

  it('falls back to REDIS_HOST and REDIS_PORT when REDIS_URL is unset', async () => {
    process.env.REDIS_URL = '';
    process.env.REDIS_HOST = 'redis-host';
    process.env.REDIS_PORT = '6381';
    const { getRedisOptions } = await import('../src/config/redis');
    const opts = getRedisOptions();

    expect(opts.host).toBe('redis-host');
    expect(opts.port).toBe(6381);
    expect(opts.tls).toBeUndefined();
  });
});
