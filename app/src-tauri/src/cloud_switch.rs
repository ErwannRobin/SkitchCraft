//! SkitchCraft Cloud is in the code; a build made with `SKITCHCRAFT_CLOUD=1` offers it, one made with `0` does not, and
//! any other build follows `CLOUD_DEFAULT` (the same variable and default drive the interface: `app/build-info.mjs`,
//! `app/src/lib/cloudSwitch.ts`). Off, no menu item, shortcut or `skitchcraft:` link leads to it.

/// Whether a build offers SkitchCraft Cloud when `SKITCHCRAFT_CLOUD` is neither 1 nor 0 (same as `CLOUD_DEFAULT` in
/// `app/build-info.mjs`).
const CLOUD_DEFAULT: bool = false;

/// Whether this build offers SkitchCraft Cloud.
pub const ENABLED: bool = is_on(option_env!("SKITCHCRAFT_CLOUD"), CLOUD_DEFAULT);

const fn is_on(value: Option<&str>, fallback: bool) -> bool {
    match value {
        Some(v) if matches!(v.as_bytes(), [b'1']) => true,
        Some(v) if matches!(v.as_bytes(), [b'0']) => false,
        _ => fallback,
    }
}

#[cfg(test)]
mod tests {
    use super::is_on;

    #[test]
    fn one_turns_it_on_zero_off_else_the_default() {
        for fallback in [false, true] {
            assert!(is_on(Some("1"), fallback));
            assert!(!is_on(Some("0"), fallback));
            assert_eq!(is_on(None, fallback), fallback);
            assert_eq!(is_on(Some(""), fallback), fallback);
            assert_eq!(is_on(Some("true"), fallback), fallback);
        }
    }

    #[test]
    fn same_default_as_the_interface() {
        let js = include_str!("../../build-info.mjs");
        let line = format!("export const CLOUD_DEFAULT = {};", super::CLOUD_DEFAULT);
        assert!(js.contains(&line), "app/build-info.mjs must hold `{line}`");
    }
}
