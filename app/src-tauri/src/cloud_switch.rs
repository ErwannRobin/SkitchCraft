//! SkitchCraft Cloud is in the code, but only a build made with `SKITCHCRAFT_CLOUD=1` offers it (the same variable
//! turns it on in the interface: `app/vite.config.ts`, `app/src/lib/cloudSwitch.ts`). Off, no menu item, shortcut or
//! `skitchcraft:` link leads to it.

/// Whether this build offers SkitchCraft Cloud.
pub const ENABLED: bool = is_on(option_env!("SKITCHCRAFT_CLOUD"));

const fn is_on(value: Option<&str>) -> bool {
    matches!(value, Some(v) if matches!(v.as_bytes(), [b'1']))
}

#[cfg(test)]
mod tests {
    use super::is_on;

    #[test]
    fn only_one_turns_it_on() {
        assert!(is_on(Some("1")));
        assert!(!is_on(None));
        assert!(!is_on(Some("")));
        assert!(!is_on(Some("0")));
        assert!(!is_on(Some("true")));
    }
}
