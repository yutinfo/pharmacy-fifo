import com.mongodb.MongoWriteException;
import com.mongodb.client.*;
import io.javalin.Javalin;
import io.javalin.http.Context;
import io.javalin.http.HttpResponseException;
import jakarta.servlet.http.HttpSession;
import org.bson.Document;
import org.bson.json.JsonMode;
import org.bson.json.JsonWriterSettings;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;
import java.math.BigDecimal;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.*;
import java.time.format.DateTimeParseException;
import java.util.*;
import java.util.regex.Pattern;
import static java.nio.charset.StandardCharsets.UTF_8;

final MongoCollection<Document> events = MongoClients.create("mongodb://d").getDatabase("a").getCollection("a");
static final ZoneId BANGKOK = ZoneId.of("Asia/Bangkok");
static final SecureRandom RANDOM = new SecureRandom();
static final Pattern SKU = Pattern.compile("[\\w-]+"), LOT = Pattern.compile("[\\w-]+/[\\w./-]+"),
    USER = Pattern.compile("[\\w.-]+"), DATE = Pattern.compile("[0-9]{4}-[0-9]{2}-[0-9]{2}");
static final Set<String> ROLES = Set.of("A", "S", "K", "X");
static final JsonWriterSettings JSON = JsonWriterSettings.builder().outputMode(JsonMode.RELAXED).build();
static final String INVALID = "ข้อมูลไม่ถูกต้อง", LOGIN_FAILED = "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง",
    FAILURE = "ไม่สามารถดำเนินการได้ กรุณาลองใหม่", TOO_LONG = "คำขอยาวเกินกำหนด";

static class Rejection extends RuntimeException {
    final int status;

    Rejection(int status, String message) {
        super(message);
        this.status = status;
    }
}

static Rejection bad(String message) {
    return new Rejection(400, message);
}

static class Input {
    static final Pattern TOKEN = Pattern.compile(
        "[\\x20\\t\\r\\n]*+(\"(?:[^\"\\\\\\x00-\\x1f]++|\\\\(?:[\"\\\\/bfnrt]|u[0-9a-fA-F]{4}))*+\"|"
        + "-?(?:0|[1-9][0-9]*)(?:\\.[0-9]+)?(?:[eE][+-]?[0-9]+)?|true|false|null|[{}\\[\\],:])");
    final java.util.regex.Matcher tokens;
    final String source;
    int offset;
    String token;

    Input(String source) {
        this.source = source;
        tokens = TOKEN.matcher(source);
        next();
    }

    void next() {
        tokens.region(offset, source.length());
        if (tokens.lookingAt()) {
            token = tokens.group(1);
            offset = tokens.end();
        } else {
            while (offset < source.length() && " \t\r\n".indexOf(source.charAt(offset)) >= 0) offset++;
            if (offset != source.length()) throw bad(INVALID);
            token = "";
        }
    }

    boolean take(String expected) {
        if (!token.equals(expected)) return false;
        next();
        return true;
    }

    String string() {
        if (!token.startsWith("\"")) throw bad(INVALID);
        String literal = token;
        next();
        var result = new StringBuilder();
        for (int i = 1; i < literal.length() - 1; i++) {
            char ch = literal.charAt(i);
            if (ch == '\\') {
                ch = switch (literal.charAt(++i)) {
                    case 'b' -> '\b';
                    case 'f' -> '\f';
                    case 'n' -> '\n';
                    case 'r' -> '\r';
                    case 't' -> '\t';
                    case 'u' -> {
                        char code = (char) Integer.parseInt(literal.substring(i + 1, i + 5), 16);
                        i += 4;
                        yield code;
                    }
                    default -> literal.charAt(i);
                };
            }
            result.append(ch);
        }
        if (result.codePoints().anyMatch(ch -> ch >= 0xd800 && ch <= 0xdfff)) throw bad(INVALID);
        return result.toString();
    }

    Object value(int depth) {
        if (token.startsWith("\"")) return string();
        if (depth < 2 && take("[")) {
            var values = new ArrayList<>();
            if (!take("]")) {
                do values.add(value(depth + 1)); while (take(","));
                if (!take("]")) throw bad(INVALID);
            }
            return values;
        }
        if (take("true")) return true;
        if (take("false")) return false;
        if (take("null")) return null;
        if (token.isEmpty() || "-0123456789".indexOf(token.charAt(0)) < 0) throw bad(INVALID);
        String number = token;
        next();
        try {
            return Integer.valueOf(number);
        } catch (NumberFormatException e) {
            return null;
        }
    }

    Document object() {
        if (!take("{")) throw bad(INVALID);
        var result = new Document();
        if (!take("}")) {
            do {
                String key = string();
                if (result.containsKey(key) || !take(":")) throw bad(INVALID);
                result.put(key, value(0));
            } while (take(","));
            if (!take("}")) throw bad(INVALID);
        }
        if (!token.isEmpty()) throw bad(INVALID);
        return result;
    }
}

record Receipt(int id, LocalDateTime time, String lot, String sku, String expiry, int cost) {}
record BuyerKey(String buyer, String key) {}

static class Order {
    final Document placed;
    String status = "PLACED";
    String changedAt;

    Order(Document placed) {
        this.placed = placed;
        changedAt = placed.getString("t");
    }
}

static class State {
    final Map<String, Document> products = new LinkedHashMap<>(), users = new HashMap<>();
    final Map<String, String> expiry = new HashMap<>();
    final Set<String> held = new HashSet<>();
    final Map<Integer, Receipt> receipts = new HashMap<>();
    final Map<Integer, Long> balance = new HashMap<>();
    final Map<String, Long> available = new HashMap<>();
    final Map<Integer, Order> orders = new HashMap<>();
    final Map<BuyerKey, Document> purchases = new HashMap<>();
    final String time;

    State(List<Document> history, String time) {
        this.time = time;
        for (var event : history) {
            int id = event.getInteger("_id");
            String op = event.getString("o"), at = event.getString("t");
            var body = event.get("b", Document.class);
            switch (op) {
                case "p" -> products.put(body.getString("n"), body);
                case "u" -> users.put(body.getString("n"), body);
                case "r" -> {
                    String lot = body.getString("l"), date = body.getString("e");
                    receipts.put(id, new Receipt(id, LocalDateTime.parse(at), lot, skuOf(lot), date, body.getInteger("c")));
                    expiry.put(lot, date);
                    balance.put(id, 0L);
                }
                case "h" -> {
                    if (body.getBoolean("h")) held.add(body.getString("n"));
                    else held.remove(body.getString("n"));
                }
                case "PLACED" -> {
                    orders.put(id, new Order(event));
                    purchases.put(new BuyerKey(event.getString("g"), body.getString("k")), event);
                }
                case "COMPLETED", "CANCELLED" -> {
                    var order = orders.get(body.getInteger("i"));
                    order.status = op;
                    order.changedAt = at;
                }
                case "j" -> {}
                default -> throw new IllegalStateException();
            }
            for (var move : movements(event)) {
                int receipt = move.getInteger("r");
                long quantity = Math.addExact(balance.get(receipt), move.getInteger("q"));
                if (quantity < 0) throw new IllegalStateException();
                balance.put(receipt, quantity);
            }
        }
        for (var receipt : receipts.values()) {
            long quantity = balance.get(receipt.id());
            if (quantity > 0 && usable(receipt) && products.get(receipt.sku()).getBoolean("a")) {
                available.merge(receipt.sku(), quantity, Math::addExact);
            }
        }
    }

    boolean usable(Receipt receipt) {
        return receipt.expiry().compareTo(time) > 0 && !held.contains(receipt.lot());
    }
}

static String skuOf(String lot) {
    return lot.substring(0, lot.indexOf('/'));
}

static List<Document> movements(Document event) {
    return event.getList("m", Document.class);
}

static Document movement(Receipt receipt, int quantity) {
    return new Document("r", receipt.id()).append("l", receipt.lot()).append("q", quantity).append("c", receipt.cost());
}

static void fields(Document body, String... keys) {
    if (!body.keySet().equals(Set.of(keys))) throw bad(INVALID);
}

static String string(Object value) {
    if (!(value instanceof String text)) throw bad(INVALID);
    return text;
}

static String required(Object value) {
    String text = string(value);
    if (text.isBlank()) throw bad(INVALID);
    return text;
}

static String matches(Object value, Pattern pattern) {
    String text = string(value);
    if (!pattern.matcher(text).matches()) throw bad(INVALID);
    return text;
}

static int number(Object value, int minimum) {
    if (!(value instanceof Integer n) || n < minimum) throw bad(INVALID);
    return n;
}

static void flag(Object value) {
    if (!(value instanceof Boolean)) throw bad(INVALID);
}

static void checkExpiry(String date, String time) {
    try {
        LocalDate.parse(date);
    } catch (DateTimeParseException e) {
        throw bad("วันหมดอายุไม่ถูกต้อง");
    }
    if (date.compareTo(time) <= 0) throw bad("วันหมดอายุต้องเป็นวันหลังจากวันนี้");
}

static byte[] derive(String password, byte[] salt) throws GeneralSecurityException {
    var spec = new PBEKeySpec(password.toCharArray(), salt, 210_000, 512);
    try {
        return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA512").generateSecret(spec).getEncoded();
    } finally {
        spec.clearPassword();
    }
}

static String hash(String password) throws GeneralSecurityException {
    byte[] salt = new byte[16];
    RANDOM.nextBytes(salt);
    var encoder = Base64.getEncoder();
    return encoder.encodeToString(salt) + ":" + encoder.encodeToString(derive(password, salt));
}

static boolean authentic(Document user, String password) throws GeneralSecurityException {
    String[] parts = user.getString("k").split(":", 2);
    var decoder = Base64.getDecoder();
    return MessageDigest.isEqual(derive(password, decoder.decode(parts[0])), decoder.decode(parts[1]));
}

static String buyer(HttpSession session) throws GeneralSecurityException {
    String key = (String) session.getAttribute("g");
    if (key == null) {
        key = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(session.getId().getBytes(UTF_8)));
        session.setAttribute("g", key);
    }
    return key;
}

static String allowed(String op) {
    return switch (op) {
        case "g", "l", "q", "PLACED" -> "GSKA";
        case "p", "r", "j", "h" -> "KA";
        case "u" -> "A";
        case "COMPLETED", "CANCELLED" -> "SA";
        default -> throw new Rejection(404, "ไม่พบคำสั่งนี้");
    };
}

static Document readBody(Context ctx, String op) {
    try {
        String source = UTF_8.newDecoder().decode(ByteBuffer.wrap(ctx.bodyAsBytes())).toString();
        if (source.codePointCount(0, source.length()) > 9_999) throw new Rejection(413, TOO_LONG);
        return new Input(source).object();
    } catch (CharacterCodingException e) {
        throw bad(op.equals("l") ? LOGIN_FAILED : INVALID);
    } catch (Rejection e) {
        if (op.equals("l") && e.status == 400) throw bad(LOGIN_FAILED);
        throw e;
    }
}

static void stockEvent(State state, String op, int id, Document body, List<Document> moves) {
    switch (op) {
        case "p" -> {
            fields(body, "n", "d", "u", "p", "m", "a");
            matches(body.get("n"), SKU);
            required(body.get("d"));
            required(body.get("u"));
            number(body.get("p"), 1);
            number(body.get("m"), 0);
            flag(body.get("a"));
        }
        case "r" -> {
            fields(body, "l", "e", "q", "c");
            String lot = matches(body.get("l"), LOT), sku = skuOf(lot);
            String date = matches(body.get("e"), DATE);
            int quantity = number(body.get("q"), 1), cost = number(body.get("c"), 0);
            if (!state.products.containsKey(sku)) throw bad("ไม่พบสินค้า " + sku);
            checkExpiry(date, state.time);
            if (!date.equals(state.expiry.getOrDefault(lot, date))) throw bad("วันหมดอายุไม่ตรงกับล็อตเดิม");
            moves.add(movement(new Receipt(id, LocalDateTime.parse(state.time), lot, sku, date, cost), quantity));
        }
        case "j" -> {
            fields(body, "i", "q", "x");
            int receipt = number(body.get("i"), 1), quantity = number(body.get("q"), Integer.MIN_VALUE);
            required(body.get("x"));
            if (!state.receipts.containsKey(receipt)) throw bad("ไม่พบครั้งรับ");
            if (quantity == 0) throw bad("จำนวนที่ปรับต้องไม่เป็นศูนย์");
            if (state.balance.get(receipt) + quantity < 0) throw bad("ยอดหลังปรับต้องไม่ติดลบ");
            moves.add(movement(state.receipts.get(receipt), quantity));
        }
        case "h" -> {
            fields(body, "n", "h", "x");
            String lot = matches(body.get("n"), LOT);
            flag(body.get("h"));
            required(body.get("x"));
            if (!state.expiry.containsKey(lot)) throw bad("ไม่พบล็อต");
        }
    }
}

static void employee(State state, Document body) throws GeneralSecurityException {
    fields(body, "n", "r", "k");
    String name = matches(body.get("n"), USER), role = string(body.get("r")), password = string(body.get("k"));
    if (!ROLES.contains(role)) throw bad("บทบาทไม่ถูกต้อง");
    if (password.isEmpty()) {
        var previous = state.users.get(name);
        if (previous == null) throw bad("กรุณาระบุรหัสผ่านสำหรับพนักงานใหม่");
        body.put("k", previous.getString("k"));
    } else {
        body.put("k", hash(password));
    }
}

static List<List<Object>> fifo(State state, List<?> lines, List<Document> moves) {
    var receipts = new HashMap<String, List<Receipt>>();
    state.receipts.values().stream()
        .filter(receipt -> state.balance.get(receipt.id()) > 0 && state.usable(receipt))
        .sorted(Comparator.comparing(Receipt::time).thenComparingInt(Receipt::id))
        .forEach(receipt -> receipts.computeIfAbsent(receipt.sku(), ignored -> new ArrayList<>()).add(receipt));
    var remaining = new HashMap<>(state.balance);
    var snapshot = new ArrayList<List<Object>>();
    for (Object item : lines) {
        if (!(item instanceof List<?> line) || line.isEmpty()) throw bad(INVALID);
        String sku = matches(line.getFirst(), SKU);
        if (line.size() != 3 || !(line.get(1) instanceof Integer quantity) || quantity < 1
            || !(line.get(2) instanceof Integer price) || price < 1) throw bad("รายการสินค้าไม่ถูกต้อง " + sku);
        var product = state.products.get(sku);
        if (product == null || !product.getBoolean("a")) throw bad("สินค้าไม่เปิดขาย " + sku);
        int currentPrice = product.getInteger("p");
        if (price != currentPrice) {
            throw bad("ราคาเปลี่ยนสำหรับ " + sku + " ราคาใหม่ " + BigDecimal.valueOf(currentPrice, 2).toPlainString() + " บาท");
        }
        int needed = quantity;
        for (var receipt : receipts.getOrDefault(sku, List.of())) {
            long left = remaining.get(receipt.id());
            int take = (int) Math.min(left, needed);
            if (take == 0) continue;
            moves.add(movement(receipt, -take));
            remaining.put(receipt.id(), left - take);
            needed -= take;
            if (needed == 0) break;
        }
        if (needed != 0) throw bad("สินค้าไม่เพียงพอ " + sku);
        snapshot.add(List.of(sku, quantity, currentPrice, product.getString("d"), product.getString("u")));
    }
    return snapshot;
}

static void finishOrder(State state, String op, Document body, List<Document> moves) {
    boolean cancel = op.equals("CANCELLED");
    if (cancel) {
        fields(body, "i", "x");
        required(body.get("x"));
    } else {
        fields(body, "i");
    }
    var order = state.orders.get(number(body.get("i"), 1));
    if (order == null || !order.status.equals("PLACED")) throw bad("ไม่พบคำสั่งซื้อที่ยังดำเนินการได้");
    for (var move : movements(order.placed)) {
        var receipt = state.receipts.get(move.getInteger("r"));
        if (cancel) moves.add(movement(receipt, -move.getInteger("q")));
        else if (!state.usable(receipt)) throw bad("ล็อตหมดอายุหรือถูกกัก กรุณายกเลิกคำสั่งซื้อ " + receipt.sku());
    }
}

static Document event(int id, String time, String actor, String op, Document body, List<Document> moves) {
    return new Document("_id", id).append("t", time).append("w", actor).append("o", op).append("b", body).append("m", moves);
}

static int nextId(List<Document> history) {
    return history.isEmpty() ? 1 : Math.incrementExact(history.getLast().getInteger("_id"));
}

List<Document> history() {
    return events.find().sort(new Document("_id", 1)).into(new ArrayList<>());
}

static Document view(State state, List<Document> history, String role, String actor, String buyer) {
    var products = new ArrayList<Document>();
    for (var product : state.products.values()) {
        if ((role.equals("G") || role.equals("S")) && !product.getBoolean("a")) continue;
        products.add(new Document(product).append("v", state.available.getOrDefault(product.getString("n"), 0L)));
    }
    var visible = new ArrayList<Document>();
    for (var event : history) {
        String op = event.getString("o");
        boolean placed = op.equals("PLACED");
        if (!switch (role) {
            case "G" -> placed && buyer != null && buyer.equals(event.getString("g"));
            case "S" -> placed;
            case "K" -> !op.equals("u");
            case "A" -> true;
            default -> false;
        }) continue;
        var item = new Document(event);
        if (role.equals("K") && (placed || op.equals("CANCELLED") || op.equals("COMPLETED"))) {
            item.remove("b");
            item.remove("g");
        } else {
            var body = new Document(event.get("b", Document.class));
            body.remove("k");
            item.put("b", body);
        }
        if (role.equals("G")) {
            item.remove("m");
            item.remove("g");
            item.put("w", null);
        } else if (role.equals("S")) {
            var moves = new ArrayList<Document>();
            for (var move : movements(event)) {
                var copy = new Document(move);
                copy.remove("c");
                moves.add(copy);
            }
            item.put("m", moves);
        }
        int id = event.getInteger("_id");
        if (placed) {
            var order = state.orders.get(id);
            item.append("s", order.status).append("d", order.changedAt);
        } else if (op.equals("r")) {
            item.append("q", state.balance.get(id)).append("h", state.held.contains(state.receipts.get(id).lot()));
        }
        visible.add(item);
    }
    return new Document("r", role).append("w", actor).append("t", state.time).append("p", products).append("e", visible);
}

void insert(Document event) {
    try {
        events.insertOne(event);
    } catch (MongoWriteException e) {
        if (e.getError().getCode() == 11000) throw new Rejection(409, "มีรายการอื่นบันทึกพร้อมกัน กรุณาลองใหม่");
        throw e;
    }
}

synchronized void put(Context ctx) throws Exception {
    var history = history();
    var state = new State(history, now());
    String op = ctx.pathParam("o");
    if (ctx.header("x") == null) throw new Rejection(403, "คำขอขาดส่วนหัวที่จำเป็น");
    var session = ctx.req().getSession(false);
    String actor = session == null ? null : (String) session.getAttribute("u");
    var account = state.users.get(actor);
    String role = account == null ? "G" : account.getString("r");
    if (role.equals("X") || account == null && actor != null) {
        session.removeAttribute("u");
        actor = null;
        role = "G";
    }
    if (!allowed(op).contains(role)) throw new Rejection(403, "ไม่มีสิทธิ์ทำรายการนี้");
    var body = readBody(ctx, op);

    String buyer = null;
    switch (op) {
        case "g" -> {
            fields(body);
            buyer = buyer(ctx.req().getSession());
        }
        case "q" -> {
            fields(body);
            if (session != null) session.invalidate();
            actor = null;
            role = "G";
        }
        case "l" -> {
            if (!body.keySet().equals(Set.of("n", "k")) || !(body.get("n") instanceof String name)
                || !USER.matcher(name).matches() || !(body.get("k") instanceof String password)) throw bad(LOGIN_FAILED);
            account = state.users.get(name);
            if (account == null || account.getString("r").equals("X") || !authentic(account, password)) throw bad(LOGIN_FAILED);
            session = ctx.req().getSession();
            buyer = buyer(session);
            ctx.req().changeSessionId();
            session.setAttribute("u", name);
            actor = name;
            role = account.getString("r");
        }
        default -> {
            var moves = new ArrayList<Document>();
            Document pending;
            if (op.equals("PLACED")) {
                fields(body, "k", "n", "f", "l");
                String key = required(body.get("k"));
                required(body.get("n"));
                required(body.get("f"));
                if (!(body.get("l") instanceof List<?> lines) || lines.isEmpty()) throw bad(INVALID);
                buyer = buyer(ctx.req().getSession());
                var previous = state.purchases.get(new BuyerKey(buyer, key));
                if (previous != null) {
                    if (!previous.get("b", Document.class).equals(body)) throw new Rejection(409, "ข้อมูลไม่ตรงกับคำสั่งซื้อเดิม");
                    reply(ctx, state, history, role, actor, buyer);
                    return;
                }
                var snapshot = fifo(state, lines, moves);
                pending = event(nextId(history), state.time, actor, op, body, moves).append("g", buyer).append("l", snapshot);
            } else {
                int id = nextId(history);
                switch (op) {
                    case "p", "r", "j", "h" -> stockEvent(state, op, id, body, moves);
                    case "u" -> employee(state, body);
                    case "COMPLETED", "CANCELLED" -> finishOrder(state, op, body, moves);
                }
                pending = event(id, state.time, actor, op, body, moves);
            }
            history.add(pending);
            state = new State(history, state.time);
            insert(pending);
        }
    }
    reply(ctx, state, history, role, actor, buyer);
}

static void reply(Context ctx, State state, List<Document> history, String role, String actor, String buyer) {
    ctx.header("Cache-Control", "no-store").contentType("application/json; charset=utf-8")
        .result(view(state, history, role, actor, buyer).toJson(JSON));
}

static String now() {
    return LocalDateTime.now(BANGKOK).toString();
}

synchronized void index(Context ctx) throws Exception {
    new State(history(), now());
    buyer(ctx.req().getSession());
    ctx.html(Files.readString(Path.of("i.html")));
}

static void error(Context ctx, int status, String message) {
    ctx.status(status).contentType("text/plain; charset=utf-8").result(message);
}

void main() throws Exception {
    if (history().isEmpty()) {
        String password = System.getenv("P");
        if (password == null || password.isEmpty()) throw new IllegalStateException("ต้องกำหนดรหัสผ่านผู้ดูแลผ่าน P");
        String time = now();
        var admin = event(1, time, null, "u", new Document("n", "admin").append("r", "A").append("k", hash(password)), List.of());
        new State(List.of(admin), time);
        try {
            insert(admin);
        } catch (Rejection e) {
            if (e.status != 409) throw e;
        }
    }
    Javalin.create(config -> {
        config.http.maxRequestSize = 39_996;
        config.routes.get("/", this::index);
        config.routes.put("/{o}", this::put);
        config.routes.exception(Rejection.class, (e, ctx) -> error(ctx, e.status, e.getMessage()));
        config.routes.exception(HttpResponseException.class, (e, ctx) -> {
            int status = e.getStatus();
            error(ctx, status, status == 413 ? TOO_LONG : status == 404 || status == 405 ? "ไม่พบคำสั่งนี้" : FAILURE);
        });
        config.routes.exception(Exception.class, (e, ctx) -> error(ctx, 400, FAILURE));
    }).start(8080);
}
