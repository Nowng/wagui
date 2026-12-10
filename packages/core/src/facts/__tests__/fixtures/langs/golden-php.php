<?php
// Golden-master fixture for PHP language testing

// Simple function
function calculateTotal($items) {
    $total = 0;
    foreach ($items as $item) {
        $total += $item['price'];
    }
    return $total;
}

// Class with methods
class ShoppingCart {
    private $items = [];
    
    public function addItem($item) {
        $this->items[] = $item;
    }
    
    public function removeItem($itemId) {
        $this->items = array_filter($this->items, function($item) use ($itemId) {
            return $item['id'] !== $itemId;
        });
    }
    
    public function getTotal() {
        return calculateTotal($this->items);
    }
}

// Interface
interface PaymentGateway {
    public function processPayment($amount);
    public function refund($transactionId);
}

// Trait
trait Loggable {
    public function log($message) {
        error_log($message);
    }
}