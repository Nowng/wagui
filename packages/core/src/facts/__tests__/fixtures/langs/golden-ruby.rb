# Golden-master fixture for Ruby language testing

# Simple method
def calculate_average(numbers)
  numbers.sum / numbers.size
end

# Class with methods
class Product
  attr_reader :name, :price
  
  def initialize(name, price)
    @name = name
    @price = price
  end
  
  def apply_discount(percentage)
    @price * (1 - percentage / 100.0)
  end
  
  def to_s
    "#{name}: $#{price}"
  end
end

# Module
module ShippingCalculator
  def self.calculate_weight(items)
    items.sum(&:weight)
  end
  
  def self.calculate_cost(weight, rate)
    weight * rate
  end
end

# Singleton class method
class Order
  def self.create_from_cart(cart)
    new(cart.items, cart.total)
  end
  
  def initialize(items, total)
    @items = items
    @total = total
  end
end