const express = require("express");
const path = require("path");
const bcrypt = require("bcrypt");
const session = require("express-session");
const multer = require("multer");
const db = require("./models/db");

const app = express();

// =======================
// MIDDLEWARE
// =======================

app.use(express.urlencoded({ extended: true }));
app.use(express.json());

app.use(session({
    secret: "codealpha_secret_key",
    resave: false,
    saveUninitialized: false
}));

// =======================
// PROFILE IMAGE UPLOAD
// =======================

const storage = multer.diskStorage({

    destination: (req, file, cb) => {
        cb(null, "uploads/");
    },

    filename: (req, file, cb) => {

        const uniqueName =
            Date.now() + "-" + file.originalname;

        cb(null, uniqueName);
    }

});

const upload = multer({
    storage: storage
});

// =======================
// VIEW ENGINE
// =======================

app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

// =======================
// STATIC FILES
// =======================

app.use(
    express.static(path.join(__dirname, "public"))
);

app.use(
    "/uploads",
    express.static(path.join(__dirname, "uploads"))
);

// =======================
// HOME
// =======================

app.get("/", (req, res) => {
    res.redirect("/login");
});

// =======================
// REGISTER
// =======================

app.get("/register", (req, res) => {
    res.render("register");
});

app.post("/register", async (req, res) => {

    const {
        username,
        email,
        password
    } = req.body;

    try {

        const hashedPassword =
            await bcrypt.hash(password, 10);

        const sql =
            "INSERT INTO users(username,email,password) VALUES(?,?,?)";

        db.query(
            sql,
            [
                username,
                email,
                hashedPassword
            ],
            (err) => {

                if (err) {
                    console.log(err);
                    return res.send(
                        "Registration Failed"
                    );
                }

                res.redirect("/login");

            }
        );

    } catch (err) {

        console.log(err);
        res.send("Something Went Wrong");

    }

});

// =======================
// LOGIN
// =======================

app.get("/login", (req, res) => {
    res.render("login");
});

app.post("/login", (req, res) => {

    const {
        email,
        password
    } = req.body;

    const sql =
        "SELECT * FROM users WHERE email=?";

    db.query(
        sql,
        [email],
        async (err, results) => {

            if (err) {
                console.log(err);
                return res.send(
                    "Database Error"
                );
            }

            if (results.length === 0) {
                return res.send(
                    "User Not Found"
                );
            }

            const user = results[0];

            const match =
                await bcrypt.compare(
                    password,
                    user.password
                );

            if (!match) {
                return res.send(
                    "Incorrect Password"
                );
            }

            req.session.user = user;

            res.redirect("/home");

        }
    );

});

// =======================
// HOME PAGE
// =======================

app.get("/home", (req, res) => {

    if (!req.session.user) {
        return res.redirect("/login");
    }

    const postsSql = `
        SELECT
            posts.*,
            users.username,

            (
                SELECT COUNT(*)
                FROM likes
                WHERE likes.post_id = posts.id
            ) AS like_count,

            (
                SELECT COUNT(*)
                FROM comments
                WHERE comments.post_id = posts.id
            ) AS comment_count

        FROM posts

        INNER JOIN users
        ON posts.user_id = users.id

        ORDER BY posts.created_at DESC
    `;

    db.query(
        postsSql,
        (err, posts) => {

            if (err) {
                console.log(err);
                return res.send(
                    "Database Error"
                );
            }

            const commentsSql = `
                SELECT
                    comments.*,
                    users.username

                FROM comments

                INNER JOIN users
                ON comments.user_id = users.id

                ORDER BY comments.created_at ASC
            `;

            db.query(
                commentsSql,
                (err, comments) => {

                    if (err) {
                        console.log(err);
                        return res.send(
                            "Database Error"
                        );
                    }

                    // =======================
                    // PENDING REQUEST COUNT
                    // =======================

                    const requestCountSql = `
                        SELECT COUNT(*) AS requestCount
                        FROM friends
                        WHERE receiver_id = ?
                        AND status = 'Pending'
                    `;

                    db.query(
                        requestCountSql,
                        [req.session.user.id],
                        (err, requestResult) => {

                            if (err) {
                                console.log(err);
                                return res.send(
                                    "Database Error"
                                );
                            }

                            res.render("home", {

                                user: req.session.user,

                                posts: posts,

                                comments: comments,

                                requestCount:
                                    requestResult[0].requestCount

                            });

                        }
                    );

                }
            );

        }
    );

});

// =======================
// PROFILE
// =======================

app.get("/profile", (req, res) => {

    if (!req.session.user) {
        return res.redirect("/login");
    }

    const userId =
        req.session.user.id;

    const sql =
        "SELECT * FROM users WHERE id = ?";

    db.query(
        sql,
        [userId],
        (err, results) => {

            if (err) {
                console.log(err);
                return res.send(
                    "Database Error"
                );
            }

            if (results.length === 0) {
                return res.send(
                    "User Not Found"
                );
            }

            res.render("profile", {
                user: results[0]
            });

        }
    );

});

// =======================
// FIND USERS
// =======================

app.get("/users", (req, res) => {

    if (!req.session.user) {
        return res.redirect("/login");
    }

    const currentUserId =
        req.session.user.id;

    const sql = `
        SELECT
            id,
            username,
            email,
            profile_image

        FROM users

        WHERE id != ?

        ORDER BY username ASC
    `;

    db.query(
        sql,
        [currentUserId],
        (err, users) => {

            if (err) {
                console.log(err);
                return res.send(
                    "Database Error"
                );
            }

            res.render("users", {
                user: req.session.user,
                users: users
            });

        }
    );

});

// =======================
// SEND FRIEND REQUEST
// =======================

app.post("/send-friend-request/:id", (req, res) => {

    if (!req.session.user) {
        return res.redirect("/login");
    }

    const senderId =
        req.session.user.id;

    const receiverId =
        req.params.id;

    if (senderId == receiverId) {
        return res.send(
            "You cannot send a friend request to yourself."
        );
    }

    const sql = `
        INSERT INTO friends
        (sender_id, receiver_id, status)
        VALUES (?, ?, 'Pending')
    `;

    db.query(
        sql,
        [
            senderId,
            receiverId
        ],
        (err) => {

            if (err) {
                console.log(err);
                return res.send(
                    "Friend Request Failed"
                );
            }

            res.redirect("/users");

        }
    );

});

// =======================
// FRIEND REQUESTS
// =======================

app.get("/friend-requests", (req, res) => {

    if (!req.session.user) {
        return res.redirect("/login");
    }

    const userId =
        req.session.user.id;

    const sql = `
        SELECT
            friends.id,
            users.username,
            users.email,
            users.profile_image

        FROM friends

        INNER JOIN users
        ON friends.sender_id = users.id

        WHERE friends.receiver_id = ?

        AND friends.status = 'Pending'

        ORDER BY friends.created_at DESC
    `;

    db.query(
        sql,
        [userId],
        (err, requests) => {

            if (err) {
                console.log(err);
                return res.send(
                    "Database Error"
                );
            }

            res.render("friend-requests", {
                user: req.session.user,
                requests: requests
            });

        }
    );

});

// =======================
// MY FRIENDS
// =======================

app.get("/friends", (req, res) => {

    if (!req.session.user) {
        return res.redirect("/login");
    }

    const userId =
        req.session.user.id;

    const sql = `
        SELECT DISTINCT
            users.id,
            users.username,
            users.email,
            users.profile_image

        FROM friends

        INNER JOIN users

        ON (
            (
                friends.sender_id = ?
                AND friends.receiver_id = users.id
            )

            OR

            (
                friends.receiver_id = ?
                AND friends.sender_id = users.id
            )
        )

        WHERE friends.status = 'Accepted'
    `;

    db.query(
        sql,
        [
            userId,
            userId
        ],
        (err, friends) => {

            if (err) {
                console.log(err);
                return res.send(
                    "Database Error"
                );
            }

            res.render("friends", {
                user: req.session.user,
                friends: friends
            });

        }
    );

});

// =======================
// VIEW FRIEND PROFILE
// =======================

app.get("/friend-profile/:id", (req, res) => {

    if (!req.session.user) {
        return res.redirect("/login");
    }

    const friendId =
        req.params.id;

    const sql = `
        SELECT
            id,
            username,
            email,
            bio,
            profile_image

        FROM users

        WHERE id = ?
    `;

    db.query(
        sql,
        [friendId],
        (err, results) => {

            if (err) {
                console.log(err);
                return res.send(
                    "Database Error"
                );
            }

            if (results.length === 0) {
                return res.send(
                    "User Not Found"
                );
            }

            res.render("friend-profile", {
                user: results[0]
            });

        }
    );

});

// =======================
// ACCEPT FRIEND REQUEST
// =======================

app.post(
    "/accept-friend-request/:id",
    (req, res) => {

        if (!req.session.user) {
            return res.redirect("/login");
        }

        const requestId =
            req.params.id;

        const userId =
            req.session.user.id;

        const sql = `
            UPDATE friends

            SET status = 'Accepted'

            WHERE id = ?

            AND receiver_id = ?

            AND status = 'Pending'
        `;

        db.query(
            sql,
            [
                requestId,
                userId
            ],
            (err) => {

                if (err) {
                    console.log(err);
                    return res.send(
                        "Accept Friend Request Failed"
                    );
                }

                res.redirect(
                    "/friend-requests"
                );

            }
        );

    }
);

// =======================
// REMOVE FRIEND
// =======================

app.post("/remove-friend/:id", (req, res) => {

    if (!req.session.user) {
        return res.redirect("/login");
    }

    const userId =
        req.session.user.id;

    const friendId =
        req.params.id;

    const sql = `
        DELETE FROM friends

        WHERE status = 'Accepted'

        AND (
            (sender_id = ? AND receiver_id = ?)

            OR

            (sender_id = ? AND receiver_id = ?)
        )
    `;

    db.query(
        sql,
        [
            userId,
            friendId,
            friendId,
            userId
        ],
        (err) => {

            if (err) {
                console.log(err);
                return res.send(
                    "Remove Friend Failed"
                );
            }

            res.redirect("/friends");

        }
    );

});

// =======================
// EDIT PROFILE - SHOW PAGE
// =======================

app.get("/edit-profile", (req, res) => {

    if (!req.session.user) {
        return res.redirect("/login");
    }

    const userId =
        req.session.user.id;

    const sql =
        "SELECT * FROM users WHERE id = ?";

    db.query(
        sql,
        [userId],
        (err, results) => {

            if (err) {
                console.log(err);
                return res.send(
                    "Database Error"
                );
            }

            if (results.length === 0) {
                return res.send(
                    "User Not Found"
                );
            }

            res.render("edit-profile", {
                user: results[0]
            });

        }
    );

});

// =======================
// EDIT PROFILE - SAVE
// =======================

app.post(
    "/edit-profile",
    upload.single("profile_image"),
    (req, res) => {

        if (!req.session.user) {
            return res.redirect("/login");
        }

        const userId =
            req.session.user.id;

        const {
            username,
            bio
        } = req.body;

        if (req.file) {

            const sql = `
                UPDATE users

                SET
                    username = ?,
                    bio = ?,
                    profile_image = ?

                WHERE id = ?
            `;

            db.query(
                sql,
                [
                    username,
                    bio,
                    req.file.filename,
                    userId
                ],
                (err) => {

                    if (err) {
                        console.log(err);
                        return res.send(
                            "Profile Update Failed"
                        );
                    }

                    req.session.user.username =
                        username;

                    req.session.user.bio =
                        bio;

                    req.session.user.profile_image =
                        req.file.filename;

                    res.redirect(
                        "/profile"
                    );

                }
            );

        } else {

            const sql = `
                UPDATE users

                SET
                    username = ?,
                    bio = ?

                WHERE id = ?
            `;

            db.query(
                sql,
                [
                    username,
                    bio,
                    userId
                ],
                (err) => {

                    if (err) {
                        console.log(err);
                        return res.send(
                            "Profile Update Failed"
                        );
                    }

                    req.session.user.username =
                        username;

                    req.session.user.bio =
                        bio;

                    res.redirect(
                        "/profile"
                    );

                }
            );

        }

    }
);

// =======================
// CREATE POST WITH IMAGE
// =======================

app.post(
    "/post",
    upload.single("post_image"),
    (req, res) => {

        if (!req.session.user) {
            return res.redirect("/login");
        }

        const content = req.body.content;

        const image = req.file
            ? req.file.filename
            : null;

        const sql = `
            INSERT INTO posts
            (user_id, content, image)
            VALUES (?, ?, ?)
        `;

        db.query(
            sql,
            [
                req.session.user.id,
                content,
                image
            ],
            (err) => {

                if (err) {
                    console.log(err);
                    return res.send("Post Failed");
                }

                res.redirect("/home");

            }
        );

    }
);

// =======================
// LIKE POST
// =======================

app.get("/like/:id", (req, res) => {

    if (!req.session.user) {
        return res.redirect("/login");
    }

    const postId =
        req.params.id;

    const userId =
        req.session.user.id;

    const sql =
        "INSERT IGNORE INTO likes(user_id, post_id) VALUES (?, ?)";

    db.query(
        sql,
        [
            userId,
            postId
        ],
        (err) => {

            if (err) {
                console.log(err);
                return res.send(
                    "Like Failed"
                );
            }

            res.redirect("/home");

        }
    );

});

// =======================
// ADD COMMENT
// =======================

app.post("/comment/:id", (req, res) => {

    if (!req.session.user) {
        return res.redirect("/login");
    }

    const postId =
        req.params.id;

    const userId =
        req.session.user.id;

    const {
        comment
    } = req.body;

    const sql =
        "INSERT INTO comments(user_id, post_id, comment) VALUES (?, ?, ?)";

    db.query(
        sql,
        [
            userId,
            postId,
            comment
        ],
        (err) => {

            if (err) {
                console.log(err);
                return res.send(
                    "Comment Failed"
                );
            }

            res.redirect("/home");

        }
    );

});
// =======================
// DELETE POST
// =======================

app.post("/delete-post/:id", (req, res) => {

    if (!req.session.user) {
        return res.redirect("/login");
    }

    const postId = req.params.id;
    const userId = req.session.user.id;

    const sql = `
        DELETE FROM posts
        WHERE id = ?
        AND user_id = ?
    `;

    db.query(
        sql,
        [postId, userId],
        (err) => {

            if (err) {
                console.log(err);
                return res.send("Delete Post Failed");
            }

            res.redirect("/home");

        }
    );

});
// =======================
// EDIT POST - SHOW PAGE
// =======================

app.get("/edit-post/:id", (req, res) => {

    if (!req.session.user) {
        return res.redirect("/login");
    }

    const postId = req.params.id;
    const userId = req.session.user.id;

    const sql = `
        SELECT *
        FROM posts
        WHERE id = ?
        AND user_id = ?
    `;

    db.query(sql, [postId, userId], (err, results) => {

        if (err) {
            console.log(err);
            return res.send("Database Error");
        }

        if (results.length === 0) {
            return res.send("Post Not Found");
        }

        res.render("edit-post", {
            post: results[0]
        });

    });

});


// =======================
// EDIT POST - SAVE
// =======================

app.post("/edit-post/:id", (req, res) => {

    if (!req.session.user) {
        return res.redirect("/login");
    }

    const postId = req.params.id;
    const userId = req.session.user.id;
    const { content } = req.body;

    const sql = `
        UPDATE posts
        SET content = ?
        WHERE id = ?
        AND user_id = ?
    `;

    db.query(
        sql,
        [content, postId, userId],
        (err) => {

            if (err) {
                console.log(err);
                return res.send("Edit Post Failed");
            }

            res.redirect("/home");

        }
    );

});
// =======================
// LOGOUT
// =======================

app.get("/logout", (req, res) => {

    req.session.destroy(() => {

        res.redirect("/login");

    });

});

// =======================
// START SERVER
// =======================

const PORT = 3000;

app.listen(PORT, () => {

    console.log(
        `🚀 Server Running on http://localhost:${PORT}`
    );

});