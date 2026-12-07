//! Umrechnung zwischen Host-Zeit (mach_absolute_time-Ticks) und Millisekunden.

/// Verhältnis Ticks → Nanosekunden (`mach_timebase_info`: ns = ticks × numer / denom).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Timebase {
  pub numer: u64,
  pub denom: u64,
}

impl Timebase {
  pub fn ms_to_ticks(self, ms: f64) -> u64 {
    if ms <= 0.0 {
      return 0;
    }
    (ms * 1e6 * self.denom as f64 / self.numer as f64).round() as u64
  }

  pub fn ticks_to_ms(self, ticks: u64) -> f64 {
    ticks as f64 * self.numer as f64 / self.denom as f64 / 1e6
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn apple_silicon_timebase() {
    let tb = Timebase { numer: 125, denom: 3 };
    assert_eq!(tb.ms_to_ticks(1.0), 24_000);
    assert!((tb.ticks_to_ms(24_000) - 1.0).abs() < 1e-9);
  }

  #[test]
  fn intel_timebase_round_trip() {
    let tb = Timebase { numer: 1, denom: 1 };
    assert_eq!(tb.ms_to_ticks(2.5), 2_500_000);
    assert!((tb.ticks_to_ms(tb.ms_to_ticks(123.456)) - 123.456).abs() < 1e-6);
  }

  #[test]
  fn negative_and_zero_ms_are_zero_ticks() {
    let tb = Timebase { numer: 125, denom: 3 };
    assert_eq!(tb.ms_to_ticks(0.0), 0);
    assert_eq!(tb.ms_to_ticks(-5.0), 0);
  }
}
