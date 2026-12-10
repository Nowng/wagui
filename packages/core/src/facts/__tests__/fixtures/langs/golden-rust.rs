// Golden-master fixtures for Phase 5 languages
// These files contain representative code structures for AST extraction testing

// Rust: functions, structs, enums, traits, impls, modules
pub fn calculate_sum(numbers: &[i32]) -> i32 {
    numbers.iter().sum()
}

pub struct Point {
    pub x: i32,
    pub y: i32,
}

pub enum Color {
    Red,
    Green,
    Blue,
}

pub trait Drawable {
    fn draw(&self);
}

impl Drawable for Point {
    fn draw(&self) {
        println!("Drawing point at ({}, {})", self.x, self.y);
    }
}

mod geometry {
    pub struct Circle {
        pub radius: f64,
    }
}