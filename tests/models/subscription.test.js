'use strict';

jest.mock('../../src/config/database', () => ({
  connectDatabase: jest.fn().mockResolvedValue(null),
  disconnectDatabase: jest.fn().mockResolvedValue(null)
}));

const Subscription = require('../../src/models/Subscription');

describe('Subscription model', () => {
  describe('findActiveByPhone', () => {
    it('is a defined static method', () => {
      expect(typeof Subscription.findActiveByPhone).toBe('function');
    });

    it('passes { createdAt: -1 } to sort', async () => {
      const mockSort = jest.fn().mockResolvedValue([]);
      jest.spyOn(Subscription, 'find').mockReturnValue({ sort: mockSort });

      await Subscription.findActiveByPhone('233244000000');

      expect(mockSort).toHaveBeenCalledWith({ createdAt: -1 });
      Subscription.find.mockRestore();
    });
  });

  describe('schema and resume()', () => {
    it('includes maxPayments in schema', () => {
      expect(Subscription.schema.path('maxPayments')).toBeDefined();
    });

    it('sets nextPaymentDate on resume() when previously undefined', async () => {
      const sub = new Subscription({
        donor: '507f1f77bcf86cd799439011',
        phoneNumber: '233244000000',
        amount: 10,
        channel: 'mtn-gh',
        frequency: 'monthly',
        status: 'paused'
      });
      sub.save = jest.fn().mockResolvedValue(sub);

      await sub.resume();

      expect(sub.status).toBe('active');
      expect(sub.nextPaymentDate).toBeInstanceOf(Date);
    });
  });
});
