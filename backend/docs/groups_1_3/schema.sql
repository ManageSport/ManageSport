-- TiDB / MySQL compatible; run on a new development database.
-- Existing tables are intentionally not overwritten.
CREATE DATABASE IF NOT EXISTS sports_venue_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE sports_venue_db;
SET time_zone = '+00:00';

CREATE TABLE IF NOT EXISTS facilities (
	id BIGINT NOT NULL AUTO_INCREMENT, 
	name VARCHAR(200) NOT NULL, 
	address VARCHAR(500) NOT NULL, 
	area VARCHAR(100), 
	phone VARCHAR(20), 
	open_time TIME NOT NULL, 
	close_time TIME NOT NULL, 
	slot_step_minutes INTEGER NOT NULL DEFAULT 30, 
	min_booking_minutes INTEGER NOT NULL DEFAULT 60, 
	default_deposit_rate NUMERIC(5, 4) NOT NULL DEFAULT 0.3, 
	timezone VARCHAR(50) NOT NULL DEFAULT 'Asia/Ho_Chi_Minh', 
	amenities JSON NOT NULL, 
	status VARCHAR(30) NOT NULL DEFAULT 'ACTIVE', 
	created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, 
	PRIMARY KEY (id), 
	CHECK (slot_step_minutes IN (30,60)), 
	CHECK (default_deposit_rate BETWEEN 0 AND 1), 
	CHECK (close_time > open_time)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS holidays (
	date DATE NOT NULL, 
	name VARCHAR(150) NOT NULL, 
	PRIMARY KEY (date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS users (
	id BIGINT NOT NULL AUTO_INCREMENT, 
	full_name VARCHAR(150) NOT NULL, 
	phone VARCHAR(20), 
	email VARCHAR(255), 
	password_hash VARCHAR(255) NOT NULL, 
	`role` VARCHAR(30) NOT NULL DEFAULT 'CUSTOMER', 
	membership_tier VARCHAR(30) NOT NULL DEFAULT 'STANDARD', 
	status VARCHAR(30) NOT NULL DEFAULT 'ACTIVE', 
	created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, 
	updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, 
	PRIMARY KEY (id), 
	UNIQUE (phone), 
	UNIQUE (email), 
	CHECK (phone IS NOT NULL OR email IS NOT NULL)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS audit_logs (
	id BIGINT NOT NULL AUTO_INCREMENT, 
	actor_id BIGINT, 
	action VARCHAR(50) NOT NULL, 
	entity_type VARCHAR(50) NOT NULL, 
	entity_id BIGINT NOT NULL, 
	before_json JSON, 
	after_json JSON, 
	ip_address VARCHAR(45), 
	created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, 
	PRIMARY KEY (id), 
	FOREIGN KEY(actor_id) REFERENCES users (id),
	INDEX idx_audit_entity (entity_type, entity_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bookings (
	id BIGINT NOT NULL AUTO_INCREMENT, 
	booking_code VARCHAR(50) NOT NULL, 
	facility_id BIGINT NOT NULL, 
	customer_id BIGINT, 
	recurring_group_id BIGINT, 
	booking_status VARCHAR(30) NOT NULL, 
	payment_status VARCHAR(30) NOT NULL, 
	source VARCHAR(20) NOT NULL, 
	court_subtotal BIGINT NOT NULL DEFAULT 0, 
	service_subtotal BIGINT NOT NULL DEFAULT 0, 
	discount_amount BIGINT NOT NULL DEFAULT 0, 
	grand_total BIGINT NOT NULL DEFAULT 0, 
	deposit_required BIGINT NOT NULL DEFAULT 0, 
	paid_amount BIGINT NOT NULL DEFAULT 0, 
	hold_expires_at DATETIME, 
	idempotency_key VARCHAR(36), 
	created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, 
	PRIMARY KEY (id), 
	UNIQUE (booking_code), 
	UNIQUE (idempotency_key), 
	FOREIGN KEY(facility_id) REFERENCES facilities (id), 
	FOREIGN KEY(customer_id) REFERENCES users (id),
	INDEX idx_booking_status (facility_id, booking_status, hold_expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS courts (
	id BIGINT NOT NULL AUTO_INCREMENT, 
	facility_id BIGINT NOT NULL, 
	name VARCHAR(150) NOT NULL, 
	sport_type VARCHAR(30) NOT NULL, 
	is_composite BOOL NOT NULL DEFAULT 0, 
	status VARCHAR(30) NOT NULL DEFAULT 'ACTIVE', 
	created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, 
	PRIMARY KEY (id), 
	UNIQUE (facility_id, name), 
	FOREIGN KEY(facility_id) REFERENCES facilities (id),
	INDEX idx_court_facility_sport (facility_id, sport_type)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS refresh_tokens (
	id BIGINT NOT NULL AUTO_INCREMENT, 
	user_id BIGINT NOT NULL, 
	token_hash VARCHAR(64) NOT NULL, 
	family_id VARCHAR(36) NOT NULL, 
	expires_at DATETIME NOT NULL, 
	revoked_at DATETIME, 
	created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, 
	PRIMARY KEY (id), 
	UNIQUE (token_hash), 
	FOREIGN KEY(user_id) REFERENCES users (id),
	INDEX idx_refresh_family (family_id),
	INDEX idx_refresh_user (user_id, revoked_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_facilities (
	user_id BIGINT NOT NULL, 
	facility_id BIGINT NOT NULL, 
	PRIMARY KEY (user_id, facility_id), 
	FOREIGN KEY(user_id) REFERENCES users (id), 
	FOREIGN KEY(facility_id) REFERENCES facilities (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS vouchers (
	id BIGINT NOT NULL AUTO_INCREMENT, 
	facility_id BIGINT NOT NULL, 
	code VARCHAR(50) NOT NULL, 
	name VARCHAR(150) NOT NULL, 
	discount_type VARCHAR(30) NOT NULL, 
	discount_value BIGINT NOT NULL, 
	max_discount_amount BIGINT, 
	min_order_amount BIGINT NOT NULL DEFAULT 0, 
	usage_limit INTEGER NOT NULL, 
	used_count INTEGER NOT NULL DEFAULT 0, 
	per_user_limit INTEGER NOT NULL DEFAULT 1, 
	valid_from DATETIME NOT NULL, 
	valid_to DATETIME NOT NULL, 
	applicable_start_time TIME, 
	applicable_end_time TIME, 
	is_active BOOL NOT NULL DEFAULT 1, 
	created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, 
	PRIMARY KEY (id), 
	UNIQUE (code), 
	CHECK (valid_to > valid_from), 
	CHECK (discount_value > 0 AND usage_limit > 0 AND per_user_limit > 0), 
	CHECK (used_count >= 0 AND used_count <= usage_limit), 
	FOREIGN KEY(facility_id) REFERENCES facilities (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS booking_slots (
	id BIGINT NOT NULL AUTO_INCREMENT, 
	booking_id BIGINT NOT NULL, 
	court_id BIGINT NOT NULL, 
	booking_date DATE NOT NULL, 
	start_time TIME NOT NULL, 
	end_time TIME NOT NULL, 
	price_breakdown_json JSON NOT NULL, 
	slot_total BIGINT NOT NULL, 
	PRIMARY KEY (id), 
	CHECK (end_time > start_time), 
	FOREIGN KEY(booking_id) REFERENCES bookings (id), 
	FOREIGN KEY(court_id) REFERENCES courts (id),
	INDEX idx_slot_range (court_id, booking_date, start_time, end_time)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS court_blocks (
	id BIGINT NOT NULL AUTO_INCREMENT, 
	court_id BIGINT NOT NULL, 
	start_at DATETIME NOT NULL, 
	end_at DATETIME NOT NULL, 
	reason VARCHAR(500) NOT NULL, 
	created_by BIGINT NOT NULL, 
	created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, 
	PRIMARY KEY (id), 
	CHECK (end_at > start_at), 
	FOREIGN KEY(court_id) REFERENCES courts (id), 
	FOREIGN KEY(created_by) REFERENCES users (id),
	INDEX idx_block_range (court_id, start_at, end_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS court_compositions (
	parent_court_id BIGINT NOT NULL, 
	child_court_id BIGINT NOT NULL, 
	PRIMARY KEY (parent_court_id, child_court_id), 
	CHECK (parent_court_id <> child_court_id), 
	FOREIGN KEY(parent_court_id) REFERENCES courts (id), 
	FOREIGN KEY(child_court_id) REFERENCES courts (id),
	INDEX idx_composition_child (child_court_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pricing_rules (
	id BIGINT NOT NULL AUTO_INCREMENT, 
	facility_id BIGINT NOT NULL, 
	name VARCHAR(150) NOT NULL, 
	sport_type VARCHAR(30) NOT NULL, 
	court_id BIGINT, 
	day_type VARCHAR(30) NOT NULL, 
	start_time TIME NOT NULL, 
	end_time TIME NOT NULL, 
	price_per_hour BIGINT NOT NULL, 
	lighting_fee_per_hour BIGINT NOT NULL DEFAULT 0, 
	priority INTEGER NOT NULL DEFAULT 1, 
	is_active BOOL NOT NULL DEFAULT 1, 
	created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, 
	PRIMARY KEY (id), 
	CHECK (end_time > start_time), 
	CHECK (price_per_hour >= 0 AND lighting_fee_per_hour >= 0), 
	FOREIGN KEY(facility_id) REFERENCES facilities (id), 
	FOREIGN KEY(court_id) REFERENCES courts (id),
	INDEX idx_pricing_lookup (facility_id, sport_type, day_type, court_id, is_active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS voucher_usages (
	id BIGINT NOT NULL AUTO_INCREMENT, 
	voucher_id BIGINT NOT NULL, 
	user_id BIGINT NOT NULL, 
	booking_id BIGINT NOT NULL, 
	discount_amount BIGINT NOT NULL, 
	created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, 
	PRIMARY KEY (id), 
	UNIQUE (booking_id), 
	FOREIGN KEY(voucher_id) REFERENCES vouchers (id), 
	FOREIGN KEY(user_id) REFERENCES users (id), 
	FOREIGN KEY(booking_id) REFERENCES bookings (id),
	INDEX idx_voucher_user (voucher_id, user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
