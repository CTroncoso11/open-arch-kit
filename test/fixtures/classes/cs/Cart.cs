namespace Shop.Cart;

public interface ICartRepository
{
    Cart Find(string id);
}

public enum CartState { Open, Paid }

public abstract class Entity
{
    public string Id { get; set; }
}

public class Cart : Entity, ICartRepository
{
    private readonly List<CartLine> lines = new();
    public CartState State { get; private set; }

    public Cart Find(string id) => this;

    public static Cart Empty() { return new Cart(); }

    internal void Add(CartLine line, int qty) { }
}

public class CartLine
{
    public decimal Price;
}
