const express = require('express');
const router = express.Router();
const schedulerService = require('../services/schedulerService');
const subscriptionProcessor = require('../services/subscriptionProcessor');
const donationService = require('../services/donationService');
const { Subscription, Donation, Donor } = require('../models');
const { adminAuth } = require('../middleware/auth');
const { parsePagination } = require('../utils/pagination');

// IDs are cuids, or 24-char hex ids carried over from MongoDB
// (isValidObjectId was used here but never defined — every :id route returned 500)
const isValidId = (id) => typeof id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(id);

const ALLOWED_DONOR_SORT_FIELDS = ['totalDonated', 'donationCount', 'createdAt', 'lastDonationAt'];

/**
 * Admin Routes
 *
 * Protected endpoints for managing subscriptions and the scheduler.
 */

// Apply admin auth to all routes
router.use(adminAuth);

/**
 * GET /api/admin/health
 * Health check endpoint
 */
router.get('/health', (req, res) => {
  res.json({
    success: true,
    status: 'healthy',
    timestamp: new Date().toISOString()
  });
});

/**
 * GET /api/admin/scheduler/status
 * Get scheduler status
 */
router.get('/scheduler/status', (req, res) => {
  const status = schedulerService.getStatus();
  res.json({
    success: true,
    scheduler: status
  });
});

/**
 * POST /api/admin/scheduler/trigger
 * Manually trigger subscription processing
 */
router.post('/scheduler/trigger', async (req, res) => {
  try {
    console.log('[ADMIN] Manual scheduler trigger requested');

    const result = await schedulerService.triggerNow();

    res.json({
      success: true,
      message: 'Subscription processing completed',
      result
    });
  } catch (error) {
    console.error('[ADMIN] Scheduler trigger error:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
});

/**
 * GET /api/admin/subscriptions
 * List all subscriptions with filters
 */
router.get('/subscriptions', async (req, res) => {
  try {
    const { status, phone } = req.query;
    const { limit, skip } = parsePagination(req.query);

    const filters = {
      status: typeof status === 'string' && status ? status : undefined,
      phoneContains: typeof phone === 'string' && phone ? phone : undefined
    };

    const [subscriptions, total] = await Promise.all([
      Subscription.list(filters, { skip, limit, includeDonor: true }),
      Subscription.count(filters)
    ]);

    res.json({
      success: true,
      total,
      count: subscriptions.length,
      subscriptions
    });
  } catch (error) {
    console.error('[ADMIN] List subscriptions error:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
});

/**
 * GET /api/admin/subscriptions/stats
 * Get subscription statistics
 */
router.get('/subscriptions/stats', async (req, res) => {
  try {
    const stats = await subscriptionProcessor.getProcessingStats();

    res.json({
      success: true,
      stats
    });
  } catch (error) {
    console.error('[ADMIN] Stats error:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
});

/**
 * GET /api/admin/subscriptions/due
 * Get subscriptions due for payment
 */
router.get('/subscriptions/due', async (req, res) => {
  try {
    const dueSubscriptions = await Subscription.findDueForPayment();

    res.json({
      success: true,
      count: dueSubscriptions.length,
      subscriptions: dueSubscriptions
    });
  } catch (error) {
    console.error('[ADMIN] Due subscriptions error:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
});

/**
 * GET /api/admin/subscriptions/:id
 * Get specific subscription details
 */
router.get('/subscriptions/:id', async (req, res) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid subscription ID'
      });
    }

    const subscription = await Subscription.findById(id, { includeDonor: true });

    if (!subscription) {
      return res.status(404).json({
        success: false,
        error: 'Subscription not found'
      });
    }

    // Get related donations
    const donations = await Donation.list({ subscriptionId: id }, { limit: 10 });

    res.json({
      success: true,
      subscription,
      recentDonations: donations
    });
  } catch (error) {
    console.error('[ADMIN] Get subscription error:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
});

/**
 * POST /api/admin/subscriptions/:id/trigger
 * Manually trigger payment for a specific subscription
 */
router.post('/subscriptions/:id/trigger', async (req, res) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid subscription ID'
      });
    }

    console.log(`[ADMIN] Manual payment trigger for subscription: ${id}`);

    const result = await subscriptionProcessor.triggerSubscriptionPayment(id);

    if (result.success) {
      res.json({
        success: true,
        message: 'Payment triggered successfully',
        result
      });
    } else {
      res.status(400).json({
        success: false,
        error: result.error || result.reason
      });
    }
  } catch (error) {
    console.error('[ADMIN] Trigger payment error:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
});

/**
 * POST /api/admin/subscriptions/:id/pause
 * Pause a subscription
 */
router.post('/subscriptions/:id/pause', async (req, res) => {
  try {
    const { id } = req.params;
    const { reason } = req.body;

    if (!isValidId(id)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid subscription ID'
      });
    }

    const result = await subscriptionProcessor.pauseSubscription(
      id,
      reason || 'Paused by admin'
    );

    if (result.success) {
      res.json({
        success: true,
        message: 'Subscription paused',
        subscription: result.subscription
      });
    } else {
      res.status(400).json({
        success: false,
        error: result.error
      });
    }
  } catch (error) {
    console.error('[ADMIN] Pause subscription error:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
});

/**
 * POST /api/admin/subscriptions/:id/resume
 * Resume a paused subscription
 */
router.post('/subscriptions/:id/resume', async (req, res) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid subscription ID'
      });
    }

    const result = await subscriptionProcessor.resumeSubscription(id);

    if (result.success) {
      res.json({
        success: true,
        message: 'Subscription resumed',
        subscription: result.subscription
      });
    } else {
      res.status(400).json({
        success: false,
        error: result.error
      });
    }
  } catch (error) {
    console.error('[ADMIN] Resume subscription error:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
});

/**
 * POST /api/admin/subscriptions/:id/cancel
 * Cancel a subscription
 */
router.post('/subscriptions/:id/cancel', async (req, res) => {
  try {
    const { id } = req.params;
    const { reason } = req.body;

    if (!isValidId(id)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid subscription ID'
      });
    }

    // Goes through donationService so the Hubtel recurring invoice is cancelled
    // too — cancelling only locally left Hubtel debiting the donor
    const result = await donationService.cancelSubscription(id, reason || 'Cancelled by admin');

    if (!result.success) {
      return res.status(result.error === 'Subscription not found' ? 404 : 500).json({
        success: false,
        error: result.error
      });
    }

    console.log(`[ADMIN] Subscription cancelled: ${id}`);

    res.json({
      success: true,
      message: 'Subscription cancelled',
      subscription: result.subscription
    });
  } catch (error) {
    console.error('[ADMIN] Cancel subscription error:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
});

/**
 * GET /api/admin/donations
 * List donations with filters
 */
router.get('/donations', async (req, res) => {
  try {
    const { status, phone, subscriptionId } = req.query;
    const { limit, skip } = parsePagination(req.query);

    if (subscriptionId !== undefined && !isValidId(subscriptionId)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid subscription ID'
      });
    }
    const filters = {
      status: typeof status === 'string' && status ? status : undefined,
      phoneContains: typeof phone === 'string' && phone ? phone : undefined,
      subscriptionId
    };

    const [donations, total] = await Promise.all([
      Donation.list(filters, { skip, limit, includeDonor: true, includeSubscription: true }),
      Donation.count(filters)
    ]);

    res.json({
      success: true,
      total,
      count: donations.length,
      donations
    });
  } catch (error) {
    console.error('[ADMIN] List donations error:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
});

/**
 * GET /api/admin/donors
 * List donors
 */
router.get('/donors', async (req, res) => {
  try {
    const { sortBy = 'totalDonated' } = req.query;
    const { limit, skip } = parsePagination(req.query);

    const sortField = ALLOWED_DONOR_SORT_FIELDS.includes(sortBy) ? sortBy : 'totalDonated';
    const [donors, total] = await Promise.all([
      Donor.list({ skip, limit, sortBy: sortField }),
      Donor.count()
    ]);

    res.json({
      success: true,
      total,
      count: donors.length,
      donors
    });
  } catch (error) {
    console.error('[ADMIN] List donors error:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error'
    });
  }
});

module.exports = router;
