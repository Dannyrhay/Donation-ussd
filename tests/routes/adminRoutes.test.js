// tests/routes/adminRoutes.test.js
'use strict';

const request = require('supertest');
const express = require('express');

const mockSubFindById = jest.fn();
const mockDonationFind = jest.fn();
const mockDonationCountDocuments = jest.fn();
const mockDonorFind = jest.fn();
const mockDonorCountDocuments = jest.fn();

jest.mock('../../src/models', () => ({
  Subscription: {
    findById: mockSubFindById
  },
  Donation: {
    find: mockDonationFind,
    countDocuments: mockDonationCountDocuments
  },
  Donor: {
    find: mockDonorFind,
    countDocuments: mockDonorCountDocuments
  }
}));

jest.mock('../../src/services/schedulerService', () => ({
  start: jest.fn(),
  stop: jest.fn(),
  getStatus: jest.fn().mockReturnValue({ enabled: false, running: false })
}));

jest.mock('../../src/services/subscriptionProcessor', () => ({
  getProcessingStats: jest.fn().mockResolvedValue({}),
  triggerSubscriptionPayment: jest.fn(),
  pauseSubscription: jest.fn(),
  resumeSubscription: jest.fn()
}));

const adminRoutes = require('../../src/routes/adminRoutes');

describe('Admin Routes regression tests', () => {
  let app;
  let savedKey;

  beforeEach(() => {
    jest.clearAllMocks();
    savedKey = process.env.ADMIN_API_KEY;
    process.env.ADMIN_API_KEY = 'test-admin-key';

    app = express();
    app.use(express.json());
    app.use('/api/admin', adminRoutes);
  });

  afterEach(() => {
    if (savedKey === undefined) delete process.env.ADMIN_API_KEY;
    else process.env.ADMIN_API_KEY = savedKey;
  });

  test('GET /subscriptions/:id returns 400 for invalid ObjectId (regression: ReferenceError)', async () => {
    const res = await request(app)
      .get('/api/admin/subscriptions/not-an-object-id')
      .set('x-admin-key', 'test-admin-key');

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Invalid subscription ID');
    expect(mockSubFindById).not.toHaveBeenCalled();
  });

  test('GET /subscriptions/:id returns 200 for valid ObjectId', async () => {
    const validId = '507f1f77bcf86cd799439011';
    mockSubFindById.mockReturnValue({
      populate: jest.fn().mockResolvedValue({ _id: validId, status: 'active' })
    });
    mockDonationFind.mockReturnValue({
      sort: jest.fn().mockReturnValue({ limit: jest.fn().mockResolvedValue([]) })
    });

    const res = await request(app)
      .get(`/api/admin/subscriptions/${validId}`)
      .set('x-admin-key', 'test-admin-key');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.subscription._id).toBe(validId);
  });

  test('POST /subscriptions/:id/cancel returns 400 for invalid ObjectId', async () => {
    const res = await request(app)
      .post('/api/admin/subscriptions/bad-id/cancel')
      .set('x-admin-key', 'test-admin-key')
      .send({ reason: 'test' });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Invalid subscription ID');
  });

  test('GET /donations rejects invalid subscriptionId with 400', async () => {
    const res = await request(app)
      .get('/api/admin/donations?subscriptionId=not-valid')
      .set('x-admin-key', 'test-admin-key');

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Invalid subscription ID');
  });

  test('GET /donors ignores disallowed sortBy and falls back to totalDonated', async () => {
    const mockLimit = jest.fn().mockResolvedValue([]);
    const mockSkip = jest.fn().mockReturnValue({ limit: mockLimit });
    const mockSort = jest.fn().mockReturnValue({ skip: mockSkip });
    mockDonorFind.mockReturnValue({ sort: mockSort });
    mockDonorCountDocuments.mockResolvedValue(0);

    const res = await request(app)
      .get('/api/admin/donors?sortBy=__proto__')
      .set('x-admin-key', 'test-admin-key');

    expect(res.status).toBe(200);
    expect(mockSort).toHaveBeenCalledWith({ totalDonated: -1 });
  });
});
