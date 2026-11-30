-- CF-04E: restore rate_limits + atomic RPC omitted from CF-03 cutover.
-- Staff/patient routes fail closed when increment_rate_limit is missing.

CREATE TABLE IF NOT EXISTS rate_limits (
  id SERIAL PRIMARY KEY,
  action VARCHAR(50) NOT NULL,
  ip_address VARCHAR(45) NOT NULL,
  request_count INT DEFAULT 1,
  window_start TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rate_limits_action_ip ON rate_limits(action, ip_address);
CREATE INDEX IF NOT EXISTS idx_rate_limits_window ON rate_limits(window_start);

ALTER TABLE rate_limits ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION increment_rate_limit(
  p_action TEXT,
  p_ip TEXT,
  p_max INT,
  p_window_seconds INT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_window_start TIMESTAMPTZ;
  v_count INT;
  v_id INT;
BEGIN
  v_window_start := NOW() - (p_window_seconds || ' seconds')::INTERVAL;

  DELETE FROM rate_limits
  WHERE action = p_action
    AND ip_address = p_ip
    AND window_start < v_window_start;

  SELECT id, request_count INTO v_id, v_count
  FROM rate_limits
  WHERE action = p_action
    AND ip_address = p_ip
    AND window_start >= v_window_start
  ORDER BY window_start DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO rate_limits (action, ip_address, request_count, window_start)
    VALUES (p_action, p_ip, 1, NOW());
    RETURN TRUE;
  END IF;

  IF v_count >= p_max THEN
    RETURN FALSE;
  END IF;

  UPDATE rate_limits
  SET request_count = request_count + 1
  WHERE id = v_id;

  RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION increment_rate_limit(TEXT, TEXT, INT, INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION increment_rate_limit(TEXT, TEXT, INT, INT) TO service_role;
