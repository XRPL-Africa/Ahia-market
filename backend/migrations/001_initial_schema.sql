-- =====================================================================
-- Ahia rebuild: MySQL 8.0.16+ (CHECK constraints enforced), InnoDB
-- Money rules: all amounts are BIGINT minor units
--   NGN = kobo, CAD = cents, XRP = drops (1 XRP = 1,000,000 drops)
-- =====================================================================

SET NAMES utf8mb4;

-- ---------------------------------------------------------------------
-- 1. GEOGRAPHY
-- ---------------------------------------------------------------------
CREATE TABLE countries (
  id         SMALLINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code       CHAR(2)      NOT NULL UNIQUE,            -- NG, CA
  name       VARCHAR(100) NOT NULL,
  currency   CHAR(3)      NOT NULL,                   -- base currency: NGN, CAD
  CONSTRAINT chk_countries_currency CHECK (currency IN ('NGN','CAD'))
) ENGINE=InnoDB;

CREATE TABLE universities (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  country_id  SMALLINT UNSIGNED NOT NULL,
  name        VARCHAR(200) NOT NULL,
  short_name  VARCHAR(30)  NULL,
  city        VARCHAR(100) NULL,
  currency    CHAR(3)      NOT NULL,                  -- copied from country for fast reads
  is_active   TINYINT(1)   NOT NULL DEFAULT 1,
  created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_university (country_id, name),
  CONSTRAINT fk_univ_country FOREIGN KEY (country_id) REFERENCES countries(id)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 2. USERS, PROFILES, KYC, WALLETS, PAYOUT ACCOUNTS
-- ---------------------------------------------------------------------
CREATE TABLE users (
  id                BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  email             VARCHAR(255) NOT NULL UNIQUE,
  phone             VARCHAR(30)  NULL UNIQUE,
  password_hash     VARCHAR(255) NOT NULL,
  university_id     INT UNSIGNED NOT NULL,            -- country + currency derive from this
  role              ENUM('user','admin') NOT NULL DEFAULT 'user',
  status            ENUM('active','suspended') NOT NULL DEFAULT 'active',
  kyc_status        ENUM('none','pending','approved','rejected') NOT NULL DEFAULT 'none',
  email_verified_at TIMESTAMP NULL,
  phone_verified_at TIMESTAMP NULL,
  last_login_at     TIMESTAMP NULL,
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_users_university (university_id),
  CONSTRAINT fk_users_university FOREIGN KEY (university_id) REFERENCES universities(id)
) ENGINE=InnoDB;

CREATE TABLE profiles (
  user_id         BIGINT UNSIGNED PRIMARY KEY,
  first_name      VARCHAR(80)  NOT NULL,
  last_name       VARCHAR(80)  NOT NULL,
  display_name    VARCHAR(100) NULL,
  avatar_url      VARCHAR(500) NULL,
  bio             VARCHAR(500) NULL,
  campus_location VARCHAR(150) NULL,                  -- hostel, faculty, etc.
  updated_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_profiles_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE kyc_submissions (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id          BIGINT UNSIGNED NOT NULL,
  id_type          ENUM('national_id','passport','drivers_license','student_id','voters_card') NOT NULL,
  id_number_enc    VARBINARY(512) NULL,               -- encrypt in the app before storing
  file_key         VARCHAR(500) NOT NULL,             -- key in PRIVATE storage, never a public URL
  selfie_key       VARCHAR(500) NULL,
  status           ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  rejection_reason VARCHAR(500) NULL,
  reviewed_by      BIGINT UNSIGNED NULL,
  submitted_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reviewed_at      TIMESTAMP NULL,
  KEY idx_kyc_user (user_id, status),
  CONSTRAINT fk_kyc_user     FOREIGN KEY (user_id)     REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_kyc_reviewer FOREIGN KEY (reviewed_by) REFERENCES users(id)
) ENGINE=InnoDB;

-- Xaman wallets a user has connected (used to PAY in XRP)
CREATE TABLE xrp_wallets (
  id            BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id       BIGINT UNSIGNED NOT NULL,
  address       VARCHAR(64) NOT NULL,                 -- classic r-address
  connected_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_used_at  TIMESTAMP NULL,
  UNIQUE KEY uq_wallet (user_id, address),
  CONSTRAINT fk_wallet_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Where a seller RECEIVES money (bank account or XRP address)
CREATE TABLE payout_accounts (
  id                 BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id            BIGINT UNSIGNED NOT NULL,
  type               ENUM('bank','xrp') NOT NULL,
  currency           CHAR(3) NOT NULL,                -- NGN, CAD or XRP
  bank_name          VARCHAR(120) NULL,
  bank_code          VARCHAR(20)  NULL,
  account_number_enc VARBINARY(256) NULL,             -- encrypt in the app
  account_name       VARCHAR(150) NULL,
  xrp_address        VARCHAR(64)  NULL,
  xrp_dest_tag       BIGINT UNSIGNED NULL,
  provider_recipient VARCHAR(100) NULL,               -- e.g. Paystack recipient code
  is_default         TINYINT(1) NOT NULL DEFAULT 0,
  created_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_pa_user (user_id),
  CONSTRAINT fk_pa_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT chk_pa_currency CHECK (currency IN ('NGN','CAD','XRP'))
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 3. CATALOG
-- ---------------------------------------------------------------------
CREATE TABLE categories (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  parent_id  INT UNSIGNED NULL,
  name       VARCHAR(100) NOT NULL,
  slug       VARCHAR(120) NOT NULL UNIQUE,
  icon       VARCHAR(100) NULL,
  position   SMALLINT NOT NULL DEFAULT 0,
  CONSTRAINT fk_cat_parent FOREIGN KEY (parent_id) REFERENCES categories(id)
) ENGINE=InnoDB;

CREATE TABLE products (
  id             BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  seller_id      BIGINT UNSIGNED NOT NULL,
  university_id  INT UNSIGNED NOT NULL,               -- copied from seller at creation; drives feed scoping
  category_id    INT UNSIGNED NOT NULL,
  title          VARCHAR(200) NOT NULL,
  description    TEXT NULL,
  price_minor    BIGINT UNSIGNED NOT NULL,
  currency       CHAR(3) NOT NULL,                    -- NGN or CAD, from the seller's university
  condition_type ENUM('new','like_new','used','refurbished') NOT NULL DEFAULT 'used',
  stock          INT UNSIGNED NOT NULL DEFAULT 1,
  status         ENUM('draft','active','sold_out','removed') NOT NULL DEFAULT 'draft',
  view_count     INT UNSIGNED NOT NULL DEFAULT 0,
  created_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_products_feed (university_id, status, created_at),   -- logged-in feed
  KEY idx_products_global (status, created_at),                -- guest feed
  KEY idx_products_category (category_id, status),
  KEY idx_products_seller (seller_id),
  FULLTEXT KEY ft_products_search (title, description),
  CONSTRAINT fk_prod_seller   FOREIGN KEY (seller_id)     REFERENCES users(id),
  CONSTRAINT fk_prod_univ     FOREIGN KEY (university_id) REFERENCES universities(id),
  CONSTRAINT fk_prod_category FOREIGN KEY (category_id)   REFERENCES categories(id),
  CONSTRAINT chk_prod_currency CHECK (currency IN ('NGN','CAD'))
) ENGINE=InnoDB;

CREATE TABLE product_images (
  id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  product_id  BIGINT UNSIGNED NOT NULL,
  url         VARCHAR(500) NOT NULL,
  position    SMALLINT NOT NULL DEFAULT 0,
  KEY idx_pimg_product (product_id, position),
  CONSTRAINT fk_pimg_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 4. CART, WISHLIST, PICKUP
-- (App rule: cart items must belong to the buyer's own university)
-- ---------------------------------------------------------------------
CREATE TABLE carts (
  id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id     BIGINT UNSIGNED NOT NULL UNIQUE,
  updated_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_cart_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE cart_items (
  id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  cart_id     BIGINT UNSIGNED NOT NULL,
  product_id  BIGINT UNSIGNED NOT NULL,
  quantity    INT UNSIGNED NOT NULL DEFAULT 1,
  added_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_cart_product (cart_id, product_id),
  CONSTRAINT fk_ci_cart    FOREIGN KEY (cart_id)    REFERENCES carts(id) ON DELETE CASCADE,
  CONSTRAINT fk_ci_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  CONSTRAINT chk_ci_qty CHECK (quantity > 0)
) ENGINE=InnoDB;

CREATE TABLE wishlist_items (
  user_id     BIGINT UNSIGNED NOT NULL,
  product_id  BIGINT UNSIGNED NOT NULL,
  added_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, product_id),
  CONSTRAINT fk_wl_user    FOREIGN KEY (user_id)    REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_wl_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE pickup_points (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  university_id  INT UNSIGNED NOT NULL,
  name           VARCHAR(150) NOT NULL,
  description    VARCHAR(300) NULL,
  is_active      TINYINT(1) NOT NULL DEFAULT 1,
  CONSTRAINT fk_pp_univ FOREIGN KEY (university_id) REFERENCES universities(id)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 5. ORDERS (one order per checkout, one seller_order per seller)
-- ---------------------------------------------------------------------
CREATE TABLE orders (
  id                BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_number      VARCHAR(20) NOT NULL UNIQUE,
  buyer_id          BIGINT UNSIGNED NOT NULL,
  university_id     INT UNSIGNED NOT NULL,
  price_currency    CHAR(3) NOT NULL,                 -- listing currency (NGN/CAD)
  payment_currency  CHAR(3) NOT NULL,                 -- what the buyer actually pays (NGN/CAD/XRP)
  payment_method    ENUM('paystack','card','xrp') NOT NULL,
  subtotal_minor    BIGINT UNSIGNED NOT NULL,         -- in price_currency
  total_paid_minor  BIGINT UNSIGNED NOT NULL,         -- in payment_currency (drops for XRP)
  fx_rate           DECIMAL(20,8) NULL,               -- price_currency -> XRP quote, if XRP
  status            ENUM('pending_payment','paid','cancelled','expired') NOT NULL DEFAULT 'pending_payment',
  paid_at           TIMESTAMP NULL,
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_orders_buyer (buyer_id, created_at),
  CONSTRAINT fk_orders_buyer FOREIGN KEY (buyer_id)      REFERENCES users(id),
  CONSTRAINT fk_orders_univ  FOREIGN KEY (university_id) REFERENCES universities(id),
  CONSTRAINT chk_orders_pay_cur CHECK (payment_currency IN ('NGN','CAD','XRP'))
) ENGINE=InnoDB;

CREATE TABLE seller_orders (
  id                  BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id            BIGINT UNSIGNED NOT NULL,
  seller_id           BIGINT UNSIGNED NOT NULL,
  buyer_id            BIGINT UNSIGNED NOT NULL,       -- denormalized for dashboards
  subtotal_minor      BIGINT UNSIGNED NOT NULL,       -- in listing currency
  settle_currency     CHAR(3) NOT NULL,               -- = order.payment_currency (seller paid as buyer paid)
  settle_gross_minor  BIGINT UNSIGNED NOT NULL,       -- this seller's share of what the buyer paid
  fee_bps             SMALLINT UNSIGNED NOT NULL,     -- snapshot of platform fee (500 = 5%)
  fee_minor           BIGINT UNSIGNED NOT NULL,
  seller_net_minor    BIGINT UNSIGNED NOT NULL,       -- gross - fee
  status              ENUM('awaiting_payment','paid','shipped','delivered',
                           'refund_requested','completed','refunded','cancelled')
                      NOT NULL DEFAULT 'awaiting_payment',
  pickup_point_id     INT UNSIGNED NULL,
  shipped_at          TIMESTAMP NULL,
  delivered_at        TIMESTAMP NULL,                 -- seller marked delivered
  buyer_confirmed_at  TIMESTAMP NULL,
  release_at          TIMESTAMP NULL,                 -- when escrow becomes available (see rules below)
  completed_at        TIMESTAMP NULL,
  auto_completed      TINYINT(1) NOT NULL DEFAULT 0,  -- 1 = released by the 7-day rule
  created_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_so_seller (seller_id, status),
  KEY idx_so_buyer (buyer_id, status),
  KEY idx_so_release (status, release_at),            -- the release job scans this
  CONSTRAINT fk_so_order  FOREIGN KEY (order_id)  REFERENCES orders(id) ON DELETE CASCADE,
  CONSTRAINT fk_so_seller FOREIGN KEY (seller_id) REFERENCES users(id),
  CONSTRAINT fk_so_buyer  FOREIGN KEY (buyer_id)  REFERENCES users(id),
  CONSTRAINT fk_so_pickup FOREIGN KEY (pickup_point_id) REFERENCES pickup_points(id)
) ENGINE=InnoDB;
-- release_at rules (set in app code):
--   buyer confirms receipt  -> release_at = buyer_confirmed_at + 3 days (refund window)
--   buyer never confirms    -> release_at = delivered_at + 7 days, auto_completed = 1, buyer flagged
--   open refund request     -> release_at is frozen until the refund is resolved

CREATE TABLE order_items (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  seller_order_id  BIGINT UNSIGNED NOT NULL,
  product_id       BIGINT UNSIGNED NOT NULL,
  title_snapshot   VARCHAR(200) NOT NULL,
  image_snapshot   VARCHAR(500) NULL,
  unit_price_minor BIGINT UNSIGNED NOT NULL,
  quantity         INT UNSIGNED NOT NULL,
  KEY idx_oi_so (seller_order_id),
  CONSTRAINT fk_oi_so      FOREIGN KEY (seller_order_id) REFERENCES seller_orders(id) ON DELETE CASCADE,
  CONSTRAINT fk_oi_product FOREIGN KEY (product_id)      REFERENCES products(id)
) ENGINE=InnoDB;

-- Flags raised on users (e.g. buyer who never confirms receipt)
CREATE TABLE user_flags (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id          BIGINT UNSIGNED NOT NULL,
  seller_order_id  BIGINT UNSIGNED NULL,
  reason           ENUM('no_receipt_confirmation','refund_abuse','policy_violation','other') NOT NULL,
  note             VARCHAR(500) NULL,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_at      TIMESTAMP NULL,
  KEY idx_flags_user (user_id, resolved_at),
  CONSTRAINT fk_flag_user FOREIGN KEY (user_id)         REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_flag_so   FOREIGN KEY (seller_order_id) REFERENCES seller_orders(id)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 6. PAYMENTS, REFUNDS, LEDGER, PAYOUTS
-- ---------------------------------------------------------------------
CREATE TABLE payments (
  id                  BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id            BIGINT UNSIGNED NOT NULL,
  provider            ENUM('paystack','stripe','xaman_xrpl') NOT NULL,
  provider_ref        VARCHAR(150) NOT NULL,
  currency            CHAR(3) NOT NULL,
  amount_minor        BIGINT UNSIGNED NOT NULL,
  status              ENUM('initiated','pending','succeeded','failed','expired','refunded') NOT NULL DEFAULT 'initiated',
  -- XRP-specific
  xumm_payload_uuid   VARCHAR(64) NULL,
  xrp_dest_tag        BIGINT UNSIGNED NULL,
  xrp_sender_address  VARCHAR(64) NULL,
  xrp_tx_hash         VARCHAR(80) NULL,
  quote_rate          DECIMAL(20,8) NULL,
  quote_expires_at    TIMESTAMP NULL,
  raw_payload         JSON NULL,
  paid_at             TIMESTAMP NULL,
  created_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_payment_ref (provider, provider_ref),
  UNIQUE KEY uq_payment_tx (xrp_tx_hash),
  KEY idx_pay_order (order_id),
  CONSTRAINT fk_pay_order FOREIGN KEY (order_id) REFERENCES orders(id)
) ENGINE=InnoDB;

CREATE TABLE refund_requests (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  seller_order_id  BIGINT UNSIGNED NOT NULL,
  requested_by     BIGINT UNSIGNED NOT NULL,          -- the buyer
  reason           ENUM('not_received','not_as_described','damaged','other') NOT NULL,
  details          TEXT NULL,
  status           ENUM('open','approved','rejected','cancelled') NOT NULL DEFAULT 'open',
  resolved_by      BIGINT UNSIGNED NULL,
  resolution_note  VARCHAR(500) NULL,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_at      TIMESTAMP NULL,
  KEY idx_rr_so (seller_order_id, status),
  CONSTRAINT fk_rr_so       FOREIGN KEY (seller_order_id) REFERENCES seller_orders(id),
  CONSTRAINT fk_rr_buyer    FOREIGN KEY (requested_by)    REFERENCES users(id),
  CONSTRAINT fk_rr_resolver FOREIGN KEY (resolved_by)     REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE payouts (
  id                 BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id            BIGINT UNSIGNED NOT NULL,
  payout_account_id  BIGINT UNSIGNED NOT NULL,
  currency           CHAR(3) NOT NULL,
  amount_minor       BIGINT UNSIGNED NOT NULL,
  status             ENUM('requested','processing','paid','failed') NOT NULL DEFAULT 'requested',
  provider_ref       VARCHAR(150) NULL,
  xrp_tx_hash        VARCHAR(80) NULL,
  failure_reason     VARCHAR(300) NULL,
  requested_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at       TIMESTAMP NULL,
  KEY idx_payouts_user (user_id, status),
  CONSTRAINT fk_po_user    FOREIGN KEY (user_id)           REFERENCES users(id),
  CONSTRAINT fk_po_account FOREIGN KEY (payout_account_id) REFERENCES payout_accounts(id)
) ENGINE=InnoDB;

-- Source of truth for every balance.
--   pending payout (per currency) = SUM(amount_minor) WHERE kind='escrow_hold' AND status='pending'
--   available to withdraw          = SUM(amount_minor) WHERE status='available'
--   user_id NULL = the platform (fee entries)
CREATE TABLE ledger_entries (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id          BIGINT UNSIGNED NULL,
  seller_order_id  BIGINT UNSIGNED NULL,
  payout_id        BIGINT UNSIGNED NULL,
  currency         CHAR(3) NOT NULL,                  -- NGN, CAD, XRP
  amount_minor     BIGINT NOT NULL,                   -- signed
  kind             ENUM('escrow_hold','platform_fee','release','refund','payout') NOT NULL,
  status           ENUM('pending','available','paid_out','reversed') NOT NULL,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_ledger_balance (user_id, currency, status),
  KEY idx_ledger_so (seller_order_id),
  CONSTRAINT fk_le_user   FOREIGN KEY (user_id)         REFERENCES users(id),
  CONSTRAINT fk_le_so     FOREIGN KEY (seller_order_id) REFERENCES seller_orders(id),
  CONSTRAINT fk_le_payout FOREIGN KEY (payout_id)       REFERENCES payouts(id),
  CONSTRAINT chk_le_currency CHECK (currency IN ('NGN','CAD','XRP'))
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 7. REVIEWS, MESSAGING, NOTIFICATIONS, MODERATION
-- ---------------------------------------------------------------------
CREATE TABLE reviews (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  seller_order_id  BIGINT UNSIGNED NOT NULL,          -- only after a completed order
  product_id       BIGINT UNSIGNED NOT NULL,
  reviewer_id      BIGINT UNSIGNED NOT NULL,
  seller_id        BIGINT UNSIGNED NOT NULL,
  rating           TINYINT UNSIGNED NOT NULL,
  body             VARCHAR(1000) NULL,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_review (seller_order_id, product_id, reviewer_id),
  KEY idx_reviews_product (product_id),
  KEY idx_reviews_seller (seller_id),
  CONSTRAINT fk_rev_so       FOREIGN KEY (seller_order_id) REFERENCES seller_orders(id),
  CONSTRAINT fk_rev_product  FOREIGN KEY (product_id)      REFERENCES products(id),
  CONSTRAINT fk_rev_reviewer FOREIGN KEY (reviewer_id)     REFERENCES users(id),
  CONSTRAINT fk_rev_seller   FOREIGN KEY (seller_id)       REFERENCES users(id),
  CONSTRAINT chk_rev_rating CHECK (rating BETWEEN 1 AND 5)
) ENGINE=InnoDB;

CREATE TABLE conversations (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  buyer_id         BIGINT UNSIGNED NOT NULL,
  seller_id        BIGINT UNSIGNED NOT NULL,
  product_id       BIGINT UNSIGNED NOT NULL,          -- one thread per buyer/seller/product
  last_message_at  TIMESTAMP NULL,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_conversation (buyer_id, seller_id, product_id),
  KEY idx_conv_seller (seller_id, last_message_at),
  KEY idx_conv_buyer (buyer_id, last_message_at),
  CONSTRAINT fk_conv_buyer   FOREIGN KEY (buyer_id)   REFERENCES users(id),
  CONSTRAINT fk_conv_seller  FOREIGN KEY (seller_id)  REFERENCES users(id),
  CONSTRAINT fk_conv_product FOREIGN KEY (product_id) REFERENCES products(id)
) ENGINE=InnoDB;

CREATE TABLE messages (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  conversation_id  BIGINT UNSIGNED NOT NULL,
  sender_id        BIGINT UNSIGNED NOT NULL,
  body             TEXT NOT NULL,
  read_at          TIMESTAMP NULL,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_msg_conv (conversation_id, id),
  CONSTRAINT fk_msg_conv   FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
  CONSTRAINT fk_msg_sender FOREIGN KEY (sender_id)       REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE notifications (
  id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id     BIGINT UNSIGNED NOT NULL,
  type        VARCHAR(50) NOT NULL,
  title       VARCHAR(200) NOT NULL,
  body        VARCHAR(500) NULL,
  data        JSON NULL,
  read_at     TIMESTAMP NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_notif_user (user_id, read_at, created_at),
  CONSTRAINT fk_notif_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE reports (
  id           BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  reporter_id  BIGINT UNSIGNED NOT NULL,
  target_type  ENUM('product','user','message') NOT NULL,
  target_id    BIGINT UNSIGNED NOT NULL,
  reason       VARCHAR(100) NOT NULL,
  details      VARCHAR(1000) NULL,
  status       ENUM('open','reviewed','dismissed') NOT NULL DEFAULT 'open',
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_report_user FOREIGN KEY (reporter_id) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE audit_logs (
  id           BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  actor_id     BIGINT UNSIGNED NULL,
  action       VARCHAR(100) NOT NULL,
  entity_type  VARCHAR(50)  NOT NULL,
  entity_id    BIGINT UNSIGNED NULL,
  meta         JSON NULL,
  ip           VARCHAR(45) NULL,
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_audit_entity (entity_type, entity_id),
  KEY idx_audit_actor (actor_id, created_at)
) ENGINE=InnoDB;

CREATE TABLE platform_settings (
  `key`       VARCHAR(80) PRIMARY KEY,
  `value`     VARCHAR(255) NOT NULL,
  updated_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 8. SEED DATA
-- ---------------------------------------------------------------------
INSERT INTO countries (code, name, currency) VALUES
  ('NG', 'Nigeria', 'NGN'),
  ('CA', 'Canada',  'CAD');

INSERT INTO platform_settings (`key`, `value`) VALUES
  ('platform_fee_bps',       '500'),   -- 5%
  ('refund_window_days',     '3'),
  ('auto_confirm_days',      '7'),
  ('xrp_quote_ttl_seconds',  '300');
