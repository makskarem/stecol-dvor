const db = require('../config/database');
const Product = require('../models/Product');
const Category = require('../models/Category');
const Wishlist = require('../models/Wishlist');

const fs = require('fs');
const path = require('path');

const { sendEmail, formatProductsList } = require('../config/email');

console.log('🔄 Загрузка mainController (упрощенная версия)...');

const mainController = {

    // ============================================
    // ГЛАВНАЯ СТРАНИЦА
    // ============================================
    index: (req, res) => {
        const sessionId = req.session.id;
        
        // Получаем ВСЕ товары с is_new = 1 (без LIMIT)
        db.all('SELECT * FROM products WHERE in_stock = 1 AND is_new = 1', [], (err, newProducts) => {
            // Получаем популярные товары (ограничиваем 10 для слайдера)
            db.all('SELECT * FROM products WHERE in_stock = 1 AND is_popular = 1 LIMIT 10', [], (err, popularProducts) => {
                db.all('SELECT * FROM categories', [], (err, categories) => {
                    Wishlist.getCount(sessionId).then(wishlistCount => {
                        res.render('pages/index', {
                            title: 'Стекольный двор - Стеклобанки и стеклобутылки',
                            popularProducts: popularProducts || [],
                            newProducts: newProducts || [],  // ← все новинки
                            categories: categories || [],
                            wishlistCount: wishlistCount || 0,
                            user: req.session.user || null
                        });
                    });
                });
            });
        });
    },

    // ============================================
    // КАТАЛОГ
    // ============================================
    catalog: (req, res) => {
        const sessionId = req.session.id;
        const categorySlug = req.query.category;
        const search = req.query.search || '';
        
        // Если выбраны "Новинки"
        let isNewFilter = false;
        if (categorySlug === 'novinki') {
            isNewFilter = true;
        }
        
        let query = 'SELECT p.*, c.name as category_name FROM products p LEFT JOIN categories c ON p.category_id = c.id WHERE p.in_stock = 1';
        let params = [];
        
        if (isNewFilter) {
            query += ' AND p.is_new = 1';
        } else if (categorySlug) {
            query += ' AND c.slug = ?';
            params.push(categorySlug);
        }
        
        if (search) {
            query += ' AND (p.name LIKE ? OR p.description LIKE ?)';
            params.push(`%${search}%`, `%${search}%`);
        }
        
        db.all(query, params, (err, products) => {
            db.all('SELECT * FROM categories', [], (err, categories) => {
                // Добавляем "Новинки" в список категорий
                const categoriesWithNew = [
                    { id: 0, name: 'Все товары', slug: '' },
                    { id: -1, name: '🆕 Новинки', slug: 'novinki' },
                    ...categories
                ];
                
                let currentCategory = null;
                if (categorySlug === 'novinki') {
                    currentCategory = { id: -1, name: 'Новинки', slug: 'novinki' };
                } else if (categorySlug) {
                    currentCategory = categories.find(c => c.slug === categorySlug);
                }
                
                Wishlist.getCount(sessionId).then(wishlistCount => {
                    res.render('pages/catalog', {
                        title: isNewFilter ? 'Новинки' : (currentCategory ? currentCategory.name : 'Каталог товаров'),
                        products: products || [],
                        categories: categoriesWithNew,
                        currentCategory: currentCategory,
                        search: search,
                        wishlistCount: wishlistCount || 0,
                        user: req.session.user || null,
                        pagination: {
                            currentPage: 1,
                            totalPages: 1,
                            total: products ? products.length : 0
                        }
                    });
                });
            });
        });
    },

    // ============================================
    // СТРАНИЦА ТОВАРА
    // ============================================
    productDetail: (req, res) => {
        const { slug } = req.params;
        const sessionId = req.session.id;
        
        db.get(
            `SELECT p.*, c.name as category_name, c.slug as category_slug 
             FROM products p 
             LEFT JOIN categories c ON p.category_id = c.id 
             WHERE p.slug = ? AND p.in_stock = 1`,
            [slug],
            (err, product) => {
                if (err || !product) {
                    return res.status(404).render('pages/error', { 
                        message: 'Товар не найден',
                        title: '404 - Товар не найден'
                    });
                }
                
                db.all('SELECT * FROM categories ORDER BY sort_order', [], (err, categories) => {
                    Wishlist.getCount(sessionId).then(wishlistCount => {
                        res.render('pages/product', {
                            title: product.name,
                            product: product,
                            categories: categories || [],
                            wishlistCount: wishlistCount || 0,
                            user: req.session.user || null
                        });
                    });
                });
            }
        );
    },

    // ============================================
    // СТРАНИЦЫ
    // ============================================
    about: (req, res) => {
        res.render('pages/about', { 
            title: 'О нас',
            user: req.session.user || null
        });
    },

    contacts: (req, res) => {
        res.render('pages/contacts', { 
            title: 'Контакты',
            user: req.session.user || null
        });
    },

    // ============================================
    // ЖЕЛАЕМОЕ
    // ============================================
    wishlist: (req, res) => {
        // Получаем список ID из query параметра
        const ids = req.query.ids ? req.query.ids.split(',').map(Number) : [];
        
        console.log('📋 Запрос желаемого, IDs:', ids);
        
        if (ids.length === 0) {
            return res.render('pages/wishlist', {
                title: 'Желаемое',
                items: [],
                count: 0,
                user: req.session.user || null
            });
        }
        
        // Создаем плейсхолдеры для запроса
        const placeholders = ids.map(() => '?').join(',');
        const query = `SELECT * FROM products WHERE id IN (${placeholders}) AND in_stock = 1`;
        
        db.all(query, ids, (err, products) => {
            if (err) {
                console.error('❌ Ошибка получения желаемого:', err);
                return res.render('pages/wishlist', {
                    title: 'Желаемое',
                    items: [],
                    count: 0,
                    user: req.session.user || null
                });
            }
            
            // Сортируем товары в том порядке, в котором они были добавлены
            const items = ids.map(id => products.find(p => p.id === id)).filter(Boolean);
            
            res.render('pages/wishlist', {
                title: 'Желаемое',
                items: items || [],
                count: items.length,
                user: req.session.user || null
            });
        });
    },

    // ============================================
    // API - ЖЕЛАЕМОЕ
    // ============================================
    addToWishlist: async (req, res) => {
        const { product_id } = req.body;
        const sessionId = req.session.id;
        
        try {
            const result = await Wishlist.addItem(sessionId, product_id);
            const count = await Wishlist.getCount(sessionId);
            
            res.json({
                success: true,
                exists: result.exists,
                count: count,
                message: result.exists ? 'Уже в желаемом' : 'Добавлено в желаемое'
            });
        } catch (error) {
            console.error('Add to wishlist error:', error);
            res.status(500).json({ success: false, message: 'Ошибка добавления' });
        }
    },

    removeFromWishlist: async (req, res) => {
        const { product_id } = req.params;
        const sessionId = req.session.id;
        
        try {
            await Wishlist.removeItem(sessionId, parseInt(product_id));
            const count = await Wishlist.getCount(sessionId);
            
            res.json({
                success: true,
                count: count,
                message: 'Удалено из желаемого'
            });
        } catch (error) {
            console.error('Remove from wishlist error:', error);
            res.status(500).json({ success: false, message: 'Ошибка удаления' });
        }
    },

    wishlistCount: async (req, res) => {
        const sessionId = req.session.id;
        
        try {
            const count = await Wishlist.getCount(sessionId);
            res.json({ count: count || 0 });
        } catch (error) {
            console.error('Wishlist count error:', error);
            res.json({ count: 0 });
        }
    },

    // ============================================
    // ФОРМА ЗАКАЗА ЗВОНКА
    // ============================================
    callRequest: async (req, res) => {
        const { name, phone, email, message, products } = req.body;
        
        console.log('📞 Новая заявка на звонок!');
        console.log(`   Имя: ${name}`);
        console.log(`   Телефон: ${phone}`);
        console.log(`   Email: ${email || 'Не указан'}`);
        console.log(`   Сообщение: ${message || 'Не указано'}`);
        console.log(`   Товары:`, products);
        
        // Формируем список товаров
        let productsList = 'Не указаны';
        let productsHtml = '<p>Не указаны</p>';
        
        if (products) {
            try {
                const items = typeof products === 'string' ? JSON.parse(products) : products;
                if (Array.isArray(items) && items.length > 0) {
                    productsList = items.map(p => `• ${p.name} - ${p.price || 'цена не указана'} ₽`).join('\n');
                    productsHtml = items.map(p => 
                        `<li>${p.name} - <strong>${p.price || 'цена не указана'} ₽</strong></li>`
                    ).join('');
                    productsHtml = `<ul>${productsHtml}</ul>`;
                }
            } catch (e) {
                productsList = String(products);
                productsHtml = `<p>${String(products)}</p>`;
            }
        }
        
        // Формируем HTML письма
        const html = `
            <h2>📞 Новая заявка с сайта "Стекольный двор"</h2>
            <p><strong>Имя:</strong> ${name}</p>
            <p><strong>Телефон:</strong> ${phone}</p>
            <p><strong>Email:</strong> ${email || 'Не указан'}</p>
            <p><strong>Сообщение:</strong> ${message || 'Не указано'}</p>
            <h3>Интересующие товары:</h3>
            ${productsHtml}
            <hr>
            <p><small>Заявка отправлена с сайта ${new Date().toLocaleString('ru-RU')}</small></p>
        `;
        
        const text = `
    Новая заявка с сайта "Стекольный двор"

    Имя: ${name}
    Телефон: ${phone}
    Email: ${email || 'Не указан'}
    Сообщение: ${message || 'Не указано'}

    Интересующие товары:
    ${productsList}

    ---
    Заявка отправлена с сайта ${new Date().toLocaleString('ru-RU')}
        `;
        
        // Отправляем email
        const emailResult = await sendEmail(
            process.env.EMAIL_USER || 'your-email@yandex.ru',
            `📞 Новая заявка от ${name}`,
            html,
            text
        );
        
        if (emailResult.success) {
            res.json({
                success: true,
                message: 'Заявка отправлена! Мы свяжемся с вами в ближайшее время.'
            });
        } else {
            console.error('❌ Ошибка отправки email:', emailResult.error);
            // Все равно отвечаем успехом, чтобы пользователь не волновался
            res.json({
                success: true,
                message: 'Заявка принята! Мы свяжемся с вами в ближайшее время.'
            });
        }
    },

    // ============================================
    // АДМИНКА - ДАШБОРД
    // ============================================
    admin: (req, res) => {
        if (!req.session.user || !req.session.user.is_admin) {
            return res.redirect('/login');
        }
        
        db.get('SELECT COUNT(*) as count FROM products WHERE in_stock = 1', [], (err, inStock) => {
            db.get('SELECT COUNT(*) as count FROM products WHERE in_stock = 0', [], (err, outStock) => {
                db.get('SELECT COUNT(*) as count FROM categories', [], (err, categoryCount) => {
                    db.get('SELECT COUNT(*) as count FROM wishlist', [], (err, wishlistCount) => {
                        db.all('SELECT * FROM orders ORDER BY created_at DESC LIMIT 5', [], (err, recentOrders) => {
                            res.render('pages/admin/dashboard', { 
                                title: 'Админ-панель',
                                stats: {
                                    total_products: (inStock ? inStock.count : 0) + (outStock ? outStock.count : 0),
                                    in_stock: inStock ? inStock.count : 0,
                                    out_stock: outStock ? outStock.count : 0,
                                    total_categories: categoryCount ? categoryCount.count : 0,
                                    wishlist_count: wishlistCount ? wishlistCount.count : 0
                                },
                                recentOrders: recentOrders || [],
                                user: req.session.user
                            });
                        });
                    });
                });
            });
        });
    },

    // ============================================
    // АДМИНКА - ТОВАРЫ
    // ============================================
    adminProducts: (req, res) => {
        if (!req.session.user || !req.session.user.is_admin) {
            return res.redirect('/login');
        }
        
        Product.getAllAdmin(1, 100).then(products => {
            res.render('pages/admin/products', { 
                title: 'Управление товарами',
                products: products || [],
                user: req.session.user
            });
        }).catch(err => {
            console.error('Admin products error:', err);
            res.render('pages/admin/products', { 
                title: 'Управление товарами',
                products: [],
                user: req.session.user
            });
        });
    },

    adminProductAdd: (req, res) => {
        if (!req.session.user || !req.session.user.is_admin) {
            return res.redirect('/login');
        }
        
        db.all('SELECT * FROM categories ORDER BY sort_order', [], (err, categories) => {
            res.render('pages/admin/product-edit', { 
                title: 'Добавление товара',
                product: null,
                categories: categories || [],
                isEdit: false,
                user: req.session.user
            });
        });
    },

    adminProductAddPost: (req, res) => {
        if (!req.session || !req.session.user || !req.session.user.is_admin) {
            return res.redirect('/login');
        }

        const { name, description, price, category_id, volume, is_new, is_popular } = req.body;
        const in_stock = req.body.in_stock ? 1 : 0;
        
        if (!name || name.trim() === '') {
            return res.redirect('/admin/products?error=' + encodeURIComponent('Название товара обязательно'));
        }
        
        const slug = name
            .toLowerCase()
            .replace(/[^а-яa-z0-9]+/g, '-')
            .replace(/^-|-$/g, '');

        let images = [];
        if (req.files && req.files.length > 0) {
            images = req.files.map(file => `/uploads/products/${file.filename}`);
        }
        
        const imagesJson = JSON.stringify(images);

        db.run(
            `INSERT INTO products 
            (name, slug, description, price, category_id, volume, in_stock, images, is_new, is_popular) 
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                name.trim(), 
                slug, 
                description || '', 
                parseFloat(price) || 0, 
                category_id || null, 
                volume || '', 
                in_stock,
                imagesJson,
                is_new ? 1 : 0, 
                is_popular ? 1 : 0
            ],
            function(err) {
                if (err) {
                    console.error('Add product error:', err);
                    return res.redirect('/admin/products?error=' + encodeURIComponent(err.message));
                }
                res.redirect('/admin/products?success=Товар добавлен');
            }
        );
    },

    adminProductEdit: (req, res) => {
        if (!req.session.user || !req.session.user.is_admin) {
            return res.redirect('/login');
        }

        const productId = req.params.id;
        Product.getById(productId).then(product => {
            if (!product) {
                return res.redirect('/admin/products?error=Товар не найден');
            }
            return db.all('SELECT * FROM categories ORDER BY sort_order', [], (err, categories) => {
                res.render('pages/admin/product-edit', {
                    title: 'Редактирование товара',
                    product: product,
                    categories: categories || [],
                    isEdit: true,
                    user: req.session.user
                });
            });
        }).catch(err => {
            console.error('Edit product error:', err);
            res.redirect('/admin/products?error=' + encodeURIComponent(err.message));
        });
    },

    adminProductEditPost: (req, res) => {
        if (!req.session || !req.session.user || !req.session.user.is_admin) {
            return res.redirect('/login');
        }

        const productId = req.params.id;
        const { name, description, price, category_id, volume, is_new, is_popular } = req.body;
        const in_stock = req.body.in_stock ? 1 : 0;
        
        if (!name || name.trim() === '') {
            return res.redirect(`/admin/products/edit/${productId}?error=` + encodeURIComponent('Название товара обязательно'));
        }
        
        const slug = name
            .toLowerCase()
            .replace(/[^а-яa-z0-9]+/g, '-')
            .replace(/^-|-$/g, '');

        db.get('SELECT * FROM products WHERE id = ?', [productId], (err, product) => {
            if (err || !product) {
                console.error('❌ Товар не найден:', err);
                return res.redirect(`/admin/products?error=Товар не найден`);
            }

            let images = [];
            try {
                images = JSON.parse(product.images || '[]');
            } catch(e) {
                images = [];
            }
            
            if (req.files && req.files.length > 0) {
                req.files.forEach(file => {
                    images.push(`/uploads/products/${file.filename}`);
                });
            }

            const imagesJson = JSON.stringify(images);

            db.run(
                `UPDATE products SET 
                name = ?,
                slug = ?,
                description = ?,
                price = ?,
                category_id = ?,
                volume = ?,
                in_stock = ?,
                images = ?,
                is_new = ?,
                is_popular = ?,
                updated_at = CURRENT_TIMESTAMP
                WHERE id = ?`,
                [
                    name.trim(),
                    slug,
                    description || '',
                    parseFloat(price) || 0,
                    category_id || null,
                    volume || '',
                    in_stock,
                    imagesJson,
                    is_new ? 1 : 0,
                    is_popular ? 1 : 0,
                    productId
                ],
                function(err) {
                    if (err) {
                        console.error('❌ Ошибка обновления:', err);
                        return res.redirect(`/admin/products/edit/${productId}?error=` + encodeURIComponent(err.message));
                    }
                    console.log('✅ Товар обновлен, in_stock:', in_stock);
                    res.redirect('/admin/products?success=Товар обновлен');
                }
            );
        });
    },

    adminProductDelete: (req, res) => {
        if (!req.session.user || !req.session.user.is_admin) {
            return res.redirect('/login');
        }

        const productId = req.params.id;
        Product.delete(productId).then(() => {
            res.redirect('/admin/products?success=Товар удален');
        }).catch(err => {
            console.error('Delete product error:', err);
            res.redirect('/admin/products?error=' + encodeURIComponent(err.message));
        });
    },

    // ============================================
    // АДМИНКА - КАТЕГОРИИ
    // ============================================
    adminCategories: (req, res) => {
        if (!req.session.user || !req.session.user.is_admin) {
            return res.redirect('/login');
        }
        
        db.all('SELECT * FROM categories ORDER BY sort_order', [], (err, categories) => {
            res.render('pages/admin/categories', { 
                title: 'Управление категориями',
                categories: categories || [],
                user: req.session.user
            });
        });
    },

    adminCategoryAdd: (req, res) => {
        if (!req.session.user || !req.session.user.is_admin) {
            return res.redirect('/login');
        }

        const { name, description, sort_order } = req.body;
        const slug = name
            .toLowerCase()
            .replace(/[^а-яa-z0-9]+/g, '-')
            .replace(/^-|-$/g, '');

        db.run(
            'INSERT INTO categories (name, slug, description, sort_order) VALUES (?, ?, ?, ?)',
            [name, slug, description || '', sort_order || 0],
            function(err) {
                if (err) {
                    console.error('Add category error:', err);
                    return res.redirect('/admin/categories?error=' + encodeURIComponent(err.message));
                }
                res.redirect('/admin/categories?success=Категория добавлена');
            }
        );
    },

    adminCategoryEdit: (req, res) => {
        if (!req.session.user || !req.session.user.is_admin) {
            return res.redirect('/login');
        }

        const categoryId = req.params.id;
        const { name, description, sort_order } = req.body;
        const slug = name
            .toLowerCase()
            .replace(/[^а-яa-z0-9]+/g, '-')
            .replace(/^-|-$/g, '');

        db.run(
            'UPDATE categories SET name = ?, slug = ?, description = ?, sort_order = ? WHERE id = ?',
            [name, slug, description || '', sort_order || 0, categoryId],
            function(err) {
                if (err) {
                    console.error('Edit category error:', err);
                    return res.redirect('/admin/categories?error=' + encodeURIComponent(err.message));
                }
                res.redirect('/admin/categories?success=Категория обновлена');
            }
        );
    },

    adminCategoryDelete: (req, res) => {
        if (!req.session.user || !req.session.user.is_admin) {
            return res.redirect('/login');
        }

        const categoryId = req.params.id;
        db.run('DELETE FROM categories WHERE id = ?', [categoryId], function(err) {
            if (err) {
                console.error('Delete category error:', err);
                return res.redirect('/admin/categories?error=' + encodeURIComponent(err.message));
            }
            res.redirect('/admin/categories?success=Категория удалена');
        });
    },

    // ============================================
    // АДМИНКА - ЗАКАЗЫ
    // ============================================
    adminOrders: (req, res) => {
        if (!req.session.user || !req.session.user.is_admin) {
            return res.redirect('/login');
        }
        
        db.all('SELECT * FROM orders ORDER BY created_at DESC', [], (err, orders) => {
            res.render('pages/admin/orders', { 
                title: 'Управление заказами',
                orders: orders || [],
                user: req.session.user
            });
        });
    },

    adminOrderDetail: (req, res) => {
        if (!req.session.user || !req.session.user.is_admin) {
            return res.redirect('/login');
        }

        const orderId = req.params.id;
        db.get('SELECT * FROM orders WHERE id = ?', [orderId], (err, order) => {
            if (!order) {
                return res.redirect('/admin/orders?error=Заказ не найден');
            }

            db.all(
                'SELECT oi.*, p.name, p.image_url FROM order_items oi JOIN products p ON oi.product_id = p.id WHERE oi.order_id = ?',
                [orderId],
                (err, items) => {
                    res.render('pages/admin/order-detail', {
                        title: 'Детали заказа #' + order.order_number,
                        order: order,
                        items: items || [],
                        user: req.session.user
                    });
                }
            );
        });
    },

    adminOrderUpdateStatus: (req, res) => {
        if (!req.session.user || !req.session.user.is_admin) {
            return res.redirect('/login');
        }

        const orderId = req.params.id;
        const { status } = req.body;

        db.run('UPDATE orders SET status = ? WHERE id = ?', [status, orderId], function(err) {
            if (err) {
                console.error('Update order status error:', err);
                return res.redirect(`/admin/orders/${orderId}?error=` + encodeURIComponent(err.message));
            }
            res.redirect(`/admin/orders/${orderId}?success=Статус обновлен`);
        });
    },

    adminProductRemoveImage: (req, res) => {
        if (!req.session.user || !req.session.user.is_admin) {
            return res.status(401).json({ success: false });
        }
        
        const productId = req.params.id;
        const index = parseInt(req.params.index);
        
        Product.removeImage(productId, index).then(() => {
            res.json({ success: true });
        }).catch(err => {
            console.error('Remove image error:', err);
            res.status(500).json({ success: false, error: err.message });
        });
    }
};

console.log('✅ mainController загружен');

module.exports = mainController;